# Spec Delta

## MODIFIED Requirements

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

### Requirement: 计划快照

系统 SHALL 把计划持久化为快照，记录生成时间、每个条目的来源与目标内容 hash，供执行与恢复复用；快照 SHALL 附带内容完整性校验值，加载时 MUST 校验通过后才可用于预演或执行。

#### Scenario: 快照可复现

- **WHEN** 用户基于同一快照多次执行或查看预演
- **THEN** 计划内容保持一致，除非用户主动修改选边

#### Scenario: 快照被篡改或损坏

- **WHEN** 计划快照的 JSON 内容被手工修改、截断或缺少完整性校验值
- **THEN** 加载失败并明确报告快照无效，不生成预演结果，也不写入任何目标文件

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

## ADDED Requirements

### Requirement: 同步计划技能名安全校验

系统 SHALL 校验进入同步计划的技能名必须为非空单段名称，MUST NOT 接受 `.`、`..`、包含 `/`、`\`、`:` 或控制字符的名称；校验失败时 SHALL 拒绝生成对应条目并报告原因，不得拼出目标根之外的路径。

#### Scenario: 畸形 frontmatter 名称

- **WHEN** spoke 记录或 hub 技能的 frontmatter `name` 为 `../../escape`、`a/b`、`C:skill` 或包含控制字符
- **THEN** 该名称不可生成计划条目，计划报告非法名称原因且目标路径不指向允许根之外

#### Scenario: 合法名称正常进入计划

- **WHEN** 技能名为单段合法名称（如 `pdf-helper`）
- **THEN** 按正常规则生成对应方向的计划条目
