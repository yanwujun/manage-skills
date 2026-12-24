# source-pull Specification

## Purpose
让用户把多个远程 git 技能仓库作为只读来源持续拉取、人工审阅上游变更，并在确认后纳入本地索引，同时保证来源内容默认不进入任何 Agent。

## Requirements

### Requirement: 源仓库配置与独立缓存

系统 SHALL 从 `~/.manage-skills/config.json` 的 `sources` 读取源仓库列表，每个源按稳定 source-id 克隆到 `~/.manage-skills/cache/sources/<source-id>/`，同一 URL 不得产生多个缓存目录。

#### Scenario: 配置两个源

- **WHEN** 用户在 `sources` 中配置两个不同的 git URL
- **THEN** 两个仓库分别克隆到各自的 `<source-id>` 目录，互不覆盖

#### Scenario: 重复 URL

- **WHEN** 用户两次添加同一个 git URL
- **THEN** 系统复用同一个 source-id 与缓存目录，不重复克隆

#### Scenario: 缓存只读

- **WHEN** 同步计划尝试把某个源缓存目录作为写入目标
- **THEN** 计划生成被拒绝，并提示该目录为只读来源

### Requirement: 首次接入确认

系统 SHALL 在源仓库首次克隆完成后展示仓库 URL、发现的技能数与 LICENSE 声明状态，用户确认前该源的技能 MUST NOT 进入索引。

#### Scenario: 用户确认接入

- **WHEN** 用户查看首次接入摘要并点击确认
- **THEN** 该源下的技能进入索引，来源标记为该 source-id

#### Scenario: 用户取消接入

- **WHEN** 用户在首次接入摘要中取消
- **THEN** 该源保持未接入状态，技能不进入索引，也不产生任何 Agent 目录写入

### Requirement: 定时快进拉取

系统 SHALL 在桌面端打开期间检查每个源的上次成功拉取时间，距上次成功拉取达到 24 小时的源执行一次 `git pull --ff-only`；启动时检查一次，运行期间至少每小时复查一次。

#### Scenario: 到期拉取

- **WHEN** 桌面端启动时某源距上次成功拉取已超过 24 小时
- **THEN** 系统对该源执行快进拉取并更新上次成功时间

#### Scenario: 未到期

- **WHEN** 某源距上次成功拉取不足 24 小时
- **THEN** 启动与定时检查都跳过该源，不发起来拉取

#### Scenario: 立即拉取

- **WHEN** 用户在设置页点击「立即拉取」
- **THEN** 系统忽略 24 小时计时，立即拉取所有已启用源

### Requirement: 拉取失败隔离

系统 SHALL 按源隔离拉取失败：单个源失败只标记该源错误并保留其旧缓存，其他源继续拉取与扫描。

#### Scenario: 单个源不可访问

- **WHEN** 某个源的远程地址不可达
- **THEN** 该源标记为错误状态，其他源正常拉取，索引中该源保留上一次成功的内容

#### Scenario: 全部源失败

- **WHEN** 所有源都拉取失败
- **THEN** 索引与本地技能不受影响，界面逐源展示失败原因

### Requirement: 上游变更与未审状态

系统 SHALL 只接受快进更新；拉取后比较每个技能目录的内容 hash 与上次确认的 hash，新增或有变化的技能标记为 `unreviewed`，无变化的技能保持已审状态。

#### Scenario: 上游新增技能

- **WHEN** 拉取后源仓库出现一个本地未确认过的技能
- **THEN** 该技能以 `unreviewed` 状态进入索引

#### Scenario: 上游修改技能

- **WHEN** 某技能目录内容 hash 与上次确认的 hash 不同
- **THEN** 该技能标记为 `unreviewed`，直到用户完成审阅确认

#### Scenario: 不能快进

- **WHEN** 源仓库发生强推或默认分支被替换导致 `git pull --ff-only` 失败
- **THEN** 该源标记错误并保留旧缓存，不自动 reset 或强制覆盖

### Requirement: 按源审阅与确认

系统 SHALL 提供按源展示的审阅视图，列出上次确认 commit 到当前 HEAD 之间新增、修改、删除的技能目录及文件级变更，允许用户勾选跳过个别技能，确认后写回新的 `reviewedCommit` 与已审 hash。

#### Scenario: 审阅全部变更

- **WHEN** 用户查看某源的变更并确认全部技能
- **THEN** 该源 `reviewedCommit` 更新为当前 HEAD，所有变更技能清除 `unreviewed`

#### Scenario: 跳过个别技能

- **WHEN** 用户在审阅中取消勾选某个技能
- **THEN** 只有被勾选的技能转为已审，被跳过的技能保持 `unreviewed`

#### Scenario: 审阅范围覆盖附属文件

- **WHEN** 某技能目录下的脚本或资源文件发生变化，而 `SKILL.md` 未变
- **THEN** 该技能仍出现在审阅变更中，并展示对应文件路径

### Requirement: 来源安全约束

系统 SHALL 在扫描源仓库时忽略 `.git`、`node_modules`、`dist`、`vendor` 目录，不跟随符号链接，并把每个源默认最多索引 1000 个技能；上限可由 `config.json` 覆盖。

#### Scenario: 仓库包含构建产物

- **WHEN** 源仓库中存在 `node_modules` 或 `dist` 下的 `SKILL.md`
- **THEN** 这些文件不被计入索引

#### Scenario: 超过技能上限

- **WHEN** 单个源发现超过 1000 个技能
- **THEN** 系统只索引按路径排序的前 1000 个，并在界面提示被截断的数量

#### Scenario: 符号链接指向仓库外

- **WHEN** 技能目录中的符号链接指向仓库外路径
- **THEN** 系统不读取该链接目标，索引中不包含越界内容

### Requirement: 来源扫描对非 UTF-8 容错

系统 SHALL 在扫描源仓库时对 `SKILL.md` 做严格 UTF-8 校验；非法编码的技能 MUST 以 `invalid` 状态进入扫描结果并附带原因，扫描过程 MUST NOT 因解码失败中断或抛出异常。LICENSE 候选中非 UTF-8 的文件 MUST 跳过，继续检查其余候选。

#### Scenario: 源仓库含非法 UTF-8 技能

- **WHEN** 源仓库某个技能的 `SKILL.md` 不是有效 UTF-8
- **THEN** 该技能以 `invalid` 状态返回且带有非 UTF-8 原因，其他技能仍正常扫描

#### Scenario: LICENSE 候选包含非法字节

- **WHEN** 源仓库的 LICENSE 文件不是有效 UTF-8
- **THEN** 该文件被跳过，扫描不崩溃；没有其他合法候选时 LICENSE 声明为未识别

### Requirement: git 仓库地址与 revision 输入校验

系统 SHALL 在执行 git 命令前校验仓库地址与 revision：地址仅允许 `https`/`http`/`ssh`/`git` 协议与严格 `git@host:path` 形式，CLI 额外允许 `file://` 以兼容本地仓库测试，桌面端 MUST 拒绝 `file://`；地址 MUST 拒绝前导 `-`、空白、控制字符、反斜杠与未知协议；revision MUST 为非空、不以前导 `-` 开头且只含安全字符；调用 git 时 MUST 使用 `--` 分隔地址/路径参数。

#### Scenario: 拒绝选项注入地址

- **WHEN** 用户添加源时传入 `--upload-pack=evil` 或 `ext::sh -c id`
- **THEN** 系统在写配置和调用 git 前返回明确错误

#### Scenario: CLI 兼容本地 file 仓库

- **WHEN** CLI 用户添加 `file:///tmp/repo` 源
- **THEN** 校验通过并正常克隆、拉取、审阅与提升

#### Scenario: 桌面拒绝 file 协议

- **WHEN** 桌面端添加 `file:///C:/secret-repo` 源或保存 `file://` 目标仓库
- **THEN** 桌面端拒绝，不调用 git、不写入配置

#### Scenario: 拒绝危险 revision

- **WHEN** 审阅 diff 传入 `--output=/tmp/x` 或含空白的 revision
- **THEN** 系统拒绝，不调用 git

### Requirement: 显式来源标识安全

系统 SHALL 在生成来源标识时拒绝 `.`、`..` 以及仅由点号组成的显式 id；其余显式 id 按既有规则规整为 `[A-Za-z0-9._-]` 并去除首尾连字符，规整后为空时回退到 URL 派生标识。来源目录 MUST 始终位于来源缓存根之下。

#### Scenario: 拒绝点号目录穿越

- **WHEN** 调用 `sourceIdFor` 传入显式 id `..`、`.` 或 `...`
- **THEN** 不返回该显式 id，回退到 `仓库名slug-哈希` 形式

#### Scenario: 普通显式 id 保持可用

- **WHEN** 传入显式 id `team/skills`
- **THEN** 返回规整后的 `team-skills`

### Requirement: 来源 CLI JSON 输出

系统 SHALL 在 `source` 命令带 `--json` 时只向标准输出打印合法 JSON；列表、状态与错误结构必须可被 `JSON.parse` 解析，进度或提示信息不得混入标准输出。

#### Scenario: source 列表 JSON

- **WHEN** 用户执行 `manage-skills source --json`
- **THEN** 标准输出为 JSON 数组或对象，不包含日志文本

#### Scenario: source JSON 模式错误

- **WHEN** JSON 模式下发生可预期错误
- **THEN** 标准输出仍为合法 JSON 错误结构，退出码非零

### Requirement: 来源扫描文件大小上限

系统 SHALL 在读取来源技能 `SKILL.md` 与 `LICENSE` 前检查文件大小；超过配置 `maxFileBytes` 时 MUST NOT 整文件读入，并将该来源技能标记为错误/跳过，继续扫描其余技能。

#### Scenario: 超大 SKILL.md

- **WHEN** 来源仓库某技能的 `SKILL.md` 大于 `maxFileBytes`
- **THEN** 该技能记录明确错误且不读取完整内容，其他技能正常扫描

#### Scenario: 超大 LICENSE

- **WHEN** 技能 `LICENSE` 大于 `maxFileBytes`
- **THEN** 按大小上限错误处理，不因读取大文件阻塞或溢出
