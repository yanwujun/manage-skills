# Spec Delta

## ADDED Requirements

### Requirement: 未审技能不得进入同步计划

系统 SHALL 在生成任何发往 Agent 的同步计划时排除 `unreviewed` 技能，并在预演摘要中报告被排除的数量与技能名。

#### Scenario: 计划包含未审技能

- **WHEN** 某来源技能在索引中为 `unreviewed`
- **THEN** 该技能不出现在任何 push 或 pull 计划条目中

#### Scenario: 审阅后重新生成计划

- **WHEN** 用户完成该技能的审阅确认并重新生成计划
- **THEN** 该技能可以按正常规则进入计划

## MODIFIED Requirements

### Requirement: hub 只读保护

系统 SHALL 允许把 `~/.agents/skills` 识别为 hub 候选并读取，MUST NOT 生成任何向该目录、已配置源缓存目录或其他外部库写入的计划条目。

#### Scenario: 共享库作为 hub

- **WHEN** 用户把 `~/.agents/skills` 指定为 hub 且存在需回收的 spoke 技能
- **THEN** 计划中不包含写入该目录的条目，并提示该目录为只读 hub

#### Scenario: 写入目标校验

- **WHEN** 生成任何计划条目
- **THEN** 目标路径不得等于只读 hub 目录、`cache/sources/` 下的任一源缓存目录或其子路径

#### Scenario: 源缓存作为写入目标

- **WHEN** 某计划条目的目标位于某个源缓存目录内
- **THEN** 该条目被拒绝生成，计划摘要标注「只读来源」