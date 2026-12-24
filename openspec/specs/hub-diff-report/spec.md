# hub-diff-report Specification

## Purpose
把各 agent 实例（spoke）与用户指定的权威技能库（hub）做只读对比，产出可直接消费的差异报告，为后续同步能力提供执行依据。

## Requirements

### Requirement: hub 布局自动识别

系统 SHALL 接受本地目录或 git 仓库作为 hub，并自动识别 `<name>/SKILL.md`、`skills/<name>/SKILL.md` 与 `kept/<name>/SKILL.md` 三种常见布局，优先级依次为 `skills/`、`kept/`、根目录。

#### Scenario: 根级布局

- **WHEN** hub 中技能位于 `<name>/SKILL.md`
- **THEN** 系统正确定位每个技能及其名称

#### Scenario: skills 子目录布局

- **WHEN** hub 中技能位于 `skills/<name>/SKILL.md`
- **THEN** 系统同样正确定位，不重复计数

#### Scenario: kept 子目录布局

- **WHEN** hub 中技能位于 `kept/<name>/SKILL.md`（目标权威仓库的落盘布局）
- **THEN** 系统正确识别该布局，`diff` 与 `sync plan --hub` 能读取提升后的技能

### Requirement: 三项差异分类

系统 SHALL 将 spoke 与 hub 的逐技能对比结果分为 only-in-hub、only-in-spoke 与 drift 三类。

#### Scenario: 仅 hub 存在的技能

- **WHEN** 某技能存在于 hub 而不在任何 spoke
- **THEN** 报告归类为 only-in-hub

#### Scenario: 仅 spoke 存在的技能

- **WHEN** 某技能存在于某个 spoke 而不在 hub
- **THEN** 报告归类为 only-in-spoke，并标注来源实例

#### Scenario: 两侧同名不同内容

- **WHEN** 同名技能在 hub 与 spoke 中内容 hash 不同
- **THEN** 报告归类为 drift，并标注两侧 hash 与 mtime

### Requirement: 双格式输出

系统 SHALL 支持 `--format md|json` 两种输出，JSON 结构稳定、可供脚本与 CI 消费。

#### Scenario: JSON 输出

- **WHEN** 用户执行 `diff --hub <path> --format json`
- **THEN** 输出为合法 JSON，包含三类差异的稳定字段结构

#### Scenario: markdown 输出

- **WHEN** 用户执行 `diff --hub <path> --format md`
- **THEN** 输出可读的 markdown 报告

### Requirement: 默认脱敏

系统 SHALL 默认不在 diff 报告中输出技能正文，仅在用户显式使用 `--full` 时附带内容。

#### Scenario: 默认 diff 报告

- **WHEN** 用户执行 `diff` 未指定 `--full`
- **THEN** 报告只含元数据与 diff 统计，不含技能正文

#### Scenario: 显式完整输出

- **WHEN** 用户执行 `diff --full`
- **THEN** 报告附带技能正文内容

### Requirement: hub 不可用时的处理

系统 SHALL 在 hub 路径不存在或 git 仓库不可访问时给出明确错误，不产出残缺报告。

#### Scenario: hub 路径不存在

- **WHEN** 用户指定的 hub 路径不存在
- **THEN** 系统报错并退出，不生成空的 diff 报告

#### Scenario: 远程 git 仓库使用本机凭据

- **WHEN** hub 为远程 git 仓库
- **THEN** 系统通过用户本机 git 凭据访问，不发起任何自建网络请求或遥测

### Requirement: hub diff 排除失效技能

系统 SHALL 在构建 hub 差异报告时排除 `stale` 的 spoke 记录，避免在 only-in-spoke 或 drift 中报告已不存在的技能。

#### Scenario: stale 记录不产生幽灵差异

- **WHEN** spoke 记录带 `stale: true` 且 hub 中没有对应技能
- **THEN** 该记录不出现在 only-in-spoke、only-in-hub 或 drift 报告中

### Requirement: 远程 hub 地址校验

系统 SHALL 仅在 hub 地址通过 git 地址校验时将其视为远程 hub 并调用 git；`ext::`、未知协议、前导 `-` 或含空白/控制字符的地址 MUST 被视为本地目录或直接报明确错误，MUST NOT 触发 git 命令。

#### Scenario: 非法远程地址不调用 git

- **WHEN** 用户传入 `ext::sh -c id` 或 `foo://host/repo` 作为 hub
- **THEN** 系统不调用 git，按本地目录不存在或非法地址返回明确错误

### Requirement: 远程 hub 缓存地址校验与隔离

系统 SHALL 对远程 hub 地址执行与来源仓库一致的 URL 校验；远程 hub 缓存 MUST 按归一化 URL 分配独立子目录，不得所有远程 hub 复用同一缓存路径。本地 hub 路径保持直接只读访问语义，不进入远程缓存目录。

#### Scenario: 不同远程 hub 互不覆盖

- **WHEN** 用户先后对比两个不同 URL 的远程 hub
- **THEN** 两者缓存分别落在由归一化 URL 派生的不同目录，互不覆盖

#### Scenario: 拒绝非法远程 hub 地址

- **WHEN** 传入 `--hub` 非法协议、含控制字符或选项注入形式的地址
- **THEN** 在拉取前拒绝并返回明确错误

#### Scenario: 本地 hub 不变

- **WHEN** 传入本地目录作为 hub
- **THEN** 直接读取该目录，不写入远程缓存目录

### Requirement: hub 对比不跟随符号链接

系统 SHALL 在 hub 布局识别、技能目录枚举与 `SKILL.md` 读取时使用不跟随符号链接的元数据；符号链接或目录联接项 MUST 不作为有效 hub 技能读取，链接目标内容不得进入差异结果。

#### Scenario: hub 技能目录为符号链接

- **WHEN** hub 根下某技能目录是指向 hub 外目录的符号链接
- **THEN** 该技能不进入有效技能列表，链接目标不被读取

#### Scenario: hub SKILL.md 为符号链接

- **WHEN** 技能目录内 `SKILL.md` 是指向 hub 外的符号链接
- **THEN** 该技能按无效或跳过处理，差异报告不包含链接目标内容

#### Scenario: 普通文件正常对比

- **WHEN** hub 内技能目录与 `SKILL.md` 为普通文件
- **THEN** 正常产出一致、漂移、仅 hub、仅 spoke 分类结果
