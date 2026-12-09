# Spec Delta

## ADDED Requirements

### Requirement: 已忽略审计项管理

系统 SHALL 在设置页展示已忽略的审计项列表（类别、技能名/路径、忽略时间），并允许逐条撤销；撤销后该项立即回到审计页并在下次扫描或 CLI `audit` 时可见。

#### Scenario: 查看已忽略项

- **WHEN** 用户进入设置页且存在已忽略的审计项
- **THEN** 页面展示每一项的类别、路径与忽略时间

#### Scenario: 撤销忽略

- **WHEN** 用户点击某条已忽略项的「撤销忽略」
- **THEN** 该条从设置页消失，审计页计数与清单立即恢复该结果

#### Scenario: 抑制表不可读

- **WHEN** `~/.manage-skills/audit-suppressions.json` 不存在或损坏
- **THEN** 设置页显示「暂无忽略记录」或损坏告警，其他设置项不受影响
