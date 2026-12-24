# Spec Delta

## ADDED Requirements

### Requirement: 桌面冲突仅包含可同步技能

系统 SHALL 在桌面端冲突分组中排除只读来源、未审与 stale 技能，仅对可同步的本机记录按 Agent + 名称聚合。

#### Scenario: 只读来源或未审记录不参与冲突

- **WHEN** 同一 Agent 下存在 source 或 unreviewed 记录与其他记录内容不同
- **THEN** 这些记录不进入冲突组，也不作为选边来源或同步目标
