# sync-plan Specification

## Purpose
把「哪些技能需要与 hub 对齐、朝哪个方向对齐」变成一份可审阅、可确认、可复现的执行计划，让任何写入都在用户明确同意之后才发生。

## Requirements

### Requirement: 从对比结果生成计划

系统 SHALL 基于 hub 与 spoke 的对比结果生成同步计划，每个条目包含来源、目标、方向（push / pull）、资源类型与动作（create / update / link / skip）。

#### Scenario: hub 有而 spoke 没有

- **WHEN** 某技能存在于 hub、不存在于目标 spoke
- **THEN** 计划中生成一条 push create 条目，目标路径为该 spoke 下的技能目录

#### Scenario: spoke 有而 hub 没有

- **WHEN** 某技能存在于 spoke、不存在于 hub，且用户选择回收
- **THEN** 计划中生成一条 pull create 条目，目标路径位于 hub 当前识别到的布局目录下：root 布局为 `<hub>/<name>/SKILL.md`，`kept/` 布局为 `<hub>/kept/<name>/SKILL.md`，`skills/` 布局为 `<hub>/skills/<name>/SKILL.md`

#### Scenario: pull 更新 hub 中已有技能

- **WHEN** 存在 drift 且用户选择 `spoke`，hub 侧同名技能位于 `kept/` 或 `skills/` 布局下
- **THEN** 计划生成 pull update 条目，目标路径指向 hub 中该技能现有的 `SKILL.md`，不在 hub 根目录生成重复副本

#### Scenario: 两侧内容一致

- **WHEN** 同名技能在 hub 与 spoke 中内容 hash 相同
- **THEN** 计划中不生成条目

### Requirement: 冲突分组与手动选边

系统 SHALL 把同名不同内容（drift）按技能分组，展示两侧元数据与内容 diff 摘要，并等待用户逐条选择 `hub`、`spoke` 或 `skip`。

#### Scenario: 未选边的冲突

- **WHEN** 存在 drift 但用户尚未选择方向
- **THEN** 该条目保持未决状态，不进入可执行计划

#### Scenario: 选边后生成条目

- **WHEN** 用户对某 drift 选择 `hub`
- **THEN** 计划生成一条以 hub 为来源、覆盖对应 spoke 的 update 条目

### Requirement: 预演清单

系统 SHALL 在不写任何文件的前提下输出预演清单，包含将创建、更新、跳过的条目数及每个目标文件的完整路径。

#### Scenario: 执行前预演

- **WHEN** 用户请求查看计划预演
- **THEN** 系统输出计数摘要与逐条目标路径，且磁盘内容不变

#### Scenario: 空计划

- **WHEN** 对比结果没有任何差异
- **THEN** 系统输出「无需同步」并生成空计划，不报错

### Requirement: 计划快照

系统 SHALL 把计划持久化为快照，记录生成时间、每个条目的来源与目标内容 hash，供执行与恢复复用；快照 SHALL 附带内容完整性校验值，加载时 MUST 校验通过后才可用于预演或执行。

#### Scenario: 快照可复现

- **WHEN** 用户基于同一快照多次执行或查看预演
- **THEN** 计划内容保持一致，除非用户主动修改选边

#### Scenario: 快照被篡改或损坏

- **WHEN** 计划快照的 JSON 内容被手工修改、截断或缺少完整性校验值
- **THEN** 加载失败并明确报告快照无效，不生成预演结果，也不写入任何目标文件

### Requirement: 同步范围约束

系统 SHALL 仅把 SKILL.md 技能与指令文件纳入计划，记忆、MCP、Hooks、子代理类资源 MUST NOT 出现在任何计划条目中。

#### Scenario: 非同步类型资源

- **WHEN** 用户对某个 MCP 配置或 Hook 请求生成同步计划
- **THEN** 系统明确报告该资源类型不支持同步，不生成条目

### Requirement: hub 只读保护

系统 SHALL 允许把 `~/.agents/skills` 识别为 hub 候选并读取，MUST NOT 生成任何向只读 hub（`~/.agents/skills`、已配置源缓存目录 `cache/sources/` 或其他显式标记只读的目录）写入的计划条目；用户自有的可写 hub 在 pull 方向 MUST 正常生成回收条目。

#### Scenario: 共享库作为 hub

- **WHEN** 用户把 `~/.agents/skills` 指定为 hub 且存在需回收的 spoke 技能
- **THEN** 计划中不包含写入该目录的条目，并提示该目录为只读 hub

#### Scenario: 用户自有 hub 回收

- **WHEN** 用户把用户自有目录指定为 hub 并以 pull 方向回收 spoke 独有技能
- **THEN** 计划正常生成 pull create 条目，目标路径按 hub 当前布局生成

#### Scenario: 写入目标校验

- **WHEN** 生成任何计划条目
- **THEN** 目标路径不得等于只读 hub 目录、`cache/sources/` 下的任一源缓存目录或其子路径

#### Scenario: 源缓存作为写入目标

- **WHEN** 某计划条目的目标位于某个源缓存目录内
- **THEN** 该条目被拒绝生成，计划摘要标注「只读来源」

### Requirement: 未审技能不得进入同步计划

系统 SHALL 在生成任何发往 Agent 的同步计划时排除 `unreviewed` 技能，并在预演摘要中报告被排除的数量与技能名。

#### Scenario: 计划包含未审技能

- **WHEN** 某来源技能在索引中为 `unreviewed`
- **THEN** 该技能不出现在任何 push 或 pull 计划条目中

#### Scenario: 审阅后重新生成计划

- **WHEN** 用户完成该技能的审阅确认并重新生成计划
- **THEN** 该技能可以按正常规则进入计划

### Requirement: 同步计划技能名安全校验

系统 SHALL 校验进入同步计划的技能名必须为非空单段名称，MUST NOT 接受 `.`、`..`、包含 `/`、`\`、`:` 或控制字符的名称；校验失败时 SHALL 拒绝生成对应条目并报告原因，不得拼出目标根之外的路径。

#### Scenario: 畸形 frontmatter 名称

- **WHEN** spoke 记录或 hub 技能的 frontmatter `name` 为 `../../escape`、`a/b`、`C:skill` 或包含控制字符
- **THEN** 该名称不可生成计划条目，计划报告非法名称原因且目标路径不指向允许根之外

#### Scenario: 合法名称正常进入计划

- **WHEN** 技能名为单段合法名称（如 `pdf-helper`）
- **THEN** 按正常规则生成对应方向的计划条目

### Requirement: 无效编码技能排除

系统 SHALL 在扫描 hub 时校验每个 `SKILL.md` 是否为有效 UTF-8；非法编码的技能 MUST 记入 `invalid` 列表（包含名称、路径与原因），MUST NOT 进入同步计划条目，并在计划预演摘要中报告被排除的编码无效技能数量。

#### Scenario: hub 含非法 UTF-8 技能

- **WHEN** hub 中某个技能的 `SKILL.md` 包含非 UTF-8 字节
- **THEN** 该技能不生成任何同步计划条目，hub 扫描结果 `invalid` 列表包含该技能及原因

#### Scenario: 预演报告编码无效技能数量

- **WHEN** 存在被排除的非法编码 hub 技能时查看计划预演
- **THEN** 输出包含「编码无效技能 N 个」，计划不因解码非法字节而中断

### Requirement: 失效技能不进入同步计划

系统 SHALL 在生成同步计划时排除 `stale` 技能，并在 `excluded.stale` 统计数量、在预演摘要中报告「已失效技能 N 个」；stale 技能不得阻止在已消失的目标路径重新创建技能。

#### Scenario: 索引中保留的 stale 技能

- **WHEN** spoke 记录带 `stale: true` 且同路径文件已不存在
- **THEN** 该记录不进入同步计划条目，计划 `excluded.stale` 增加 1，预演提示已失效技能数量

#### Scenario: stale 技能路径重新同步

- **WHEN** hub 存在某技能且 spoke 侧仅有同路径的 stale 旧记录
- **THEN** 计划仍可生成正常的 create 条目，不被 stale 记录屏蔽

### Requirement: 同步资格判定统一导出

系统 SHALL 导出统一的记录同步资格判定：非法名称、stale、只读来源与未审技能均为不合格记录，桌面端冲突分组、同步队列与执行兜底 MUST 复用同一判定。

#### Scenario: 桌面队列排除不合格记录

- **WHEN** 桌面端收到包含 source、unreviewed 或 stale 技能的索引
- **THEN** 这些记录不进入冲突分组或同步队列，也不能作为选边来源或归档目标

### Requirement: sync 命令统一解析 hub

系统 SHALL 让 `sync --hub` 与 `diff --hub` 复用同一 hub 解析逻辑：支持远程 URL 拉取到隔离缓存与本地路径直接访问，并复用地址校验；帮助文本与实现支持形式一致。

#### Scenario: sync 使用远程 hub

- **WHEN** 用户执行 `manage-skills sync --hub <远程URL> --dry-run`
- **THEN** 命令先解析/拉取该远程 hub 缓存，再生成同步计划，不把 URL 当成本地路径

#### Scenario: sync 使用本地 hub

- **WHEN** 用户执行 `manage-skills sync --hub ./hub`
- **THEN** 直接读取该本地目录并生成计划

### Requirement: 同步计划目标哈希必填

同步计划 schema 与解析 MUST 要求每个同步条目显式包含 `targetHash` 字段：创建类条目（`action: create`）MUST 为 `null`，更新/冲突/跳过条目（目标已存在）MUST 为合法 SHA-256 十六进制字符串；字段缺失或类型不符的计划 MUST 被拒绝，不得进入执行阶段。生成器 SHALL 始终写出该字段。

#### Scenario: 拒绝缺失 targetHash 的旧计划

- **WHEN** 输入计划缺少某条目的 `targetHash`
- **THEN** 计划解析失败并返回明确错误，不执行任何写入

#### Scenario: 生成计划包含目标哈希

- **WHEN** core 生成同步计划
- **THEN** 创建类条目 `targetHash` 为 `null`，目标已存在的条目包含计算得到的哈希

#### Scenario: 更新条目 targetHash 非法

- **WHEN** 计划中 `action: update` 的条目 `targetHash` 为 `null` 或非十六进制字符串
- **THEN** 计划校验失败并拒绝执行

### Requirement: 同步命令文档与实现一致

同步相关文档 SHALL 使用当前 CLI 实际存在的命令与参数，MUST NOT 记载不存在的删除子命令；路径示例 MUST 使用平台无关表达或明确说明 Windows/POSIX 对应目录，不得以 `~/` 作为唯一示例。

#### Scenario: 文档不出现不存在的 prune 删除说明

- **WHEN** 检查 `docs/sync.md` 中关于备份清理的说明
- **THEN** 只引用实际存在的 `backup prune` 命令

#### Scenario: 路径示例跨平台

- **WHEN** 检查同步文档示例中的 manage 目录表达
- **THEN** 示例使用 `<manage-dir>` 或等价说明，而非仅写 `~/...`
