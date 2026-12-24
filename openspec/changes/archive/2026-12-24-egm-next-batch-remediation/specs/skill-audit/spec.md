# Spec Delta

## ADDED Requirements

### Requirement: 审计排除失效记录并提供清理入口

系统 SHALL 在审计中排除 `stale` 记录，避免报告已不存在的技能问题；索引存储 SHALL 提供显式清理 stale 记录的能力；CLI `scan --prune-stale` SHALL 在扫描合并后清理 stale 并输出清理数量，未指定该选项时保持原有保留行为。

#### Scenario: stale 记录不产生审计问题

- **WHEN** 索引中包含已标记 `stale` 的记录
- **THEN** 该记录不参与漂移、重复、无效、相似或版本漂移检测

#### Scenario: 显式清理 stale

- **WHEN** 用户执行 `manage-skills scan --prune-stale`
- **THEN** 扫描结果中不再包含 stale 记录，摘要报告本次清理的数量
