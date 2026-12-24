# Spec Delta

## ADDED Requirements

### Requirement: hub diff 排除失效技能

系统 SHALL 在构建 hub 差异报告时排除 `stale` 的 spoke 记录，避免在 only-in-spoke 或 drift 中报告已不存在的技能。

#### Scenario: stale 记录不产生幽灵差异

- **WHEN** spoke 记录带 `stale: true` 且 hub 中没有对应技能
- **THEN** 该记录不出现在 only-in-spoke、only-in-hub 或 drift 报告中
