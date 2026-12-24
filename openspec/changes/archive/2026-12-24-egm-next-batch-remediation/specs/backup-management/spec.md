# Spec Delta

## ADDED Requirements

### Requirement: 备份清理仅作用于同步时间戳备份

系统 SHALL 仅把名称符合同步时间戳格式的目录视为可管理的同步备份；`promote-*`、`prune-*`、`.lock` 与未知目录 MUST 不被清理，也不占用「保留最近 N 份」的名额。桌面端备份列表 SHALL 同样只列出同步备份目录。

#### Scenario: 混合目录清理

- **WHEN** 备份根目录同时存在多个同步时间戳目录与 `promote-*` / `prune-*` / 未知目录，用户执行保留最近 1 份的清理
- **THEN** 仅最旧的同步时间戳目录被删除；`promote-*`、`prune-*` 与未知目录原样保留，且不影响保留名额计算

#### Scenario: 备份列表过滤非同步目录

- **WHEN** 用户打开桌面端备份视图
- **THEN** 列表只展示同步时间戳备份目录，不显示提升备份与清理备份
