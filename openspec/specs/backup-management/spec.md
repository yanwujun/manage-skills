# backup-management Specification

## Purpose
TBD - created by archiving change 2026-12-04-desktop-dark-theme-and-insights. Update Purpose after archive.

## Requirements

### Requirement: 备份列表与清理

系统 SHALL 列出 `~/.manage-skills/backups/` 下的备份目录（名称、时间、文件数），并允许用户按「保留最近 N 份」预览将删除的备份；实际删除前 MUST 二次确认，且只能删除该目录内的子目录。

#### Scenario: 列出备份

- **WHEN** 用户进入「备份」视图
- **THEN** 系统展示备份目录列表；目录不存在或为空时显示空状态

#### Scenario: 预览清理

- **WHEN** 用户输入保留份数并点击「预览清理」
- **THEN** 系统只计算并展示将删除的数量与目录名，不修改磁盘

#### Scenario: 确认删除

- **WHEN** 用户在二次确认对话框点击「确认删除」
- **THEN** 系统删除预览中的备份目录并刷新列表

#### Scenario: 越界保护

- **WHEN** 删除目标不是 `~/.manage-skills` 内的子目录
- **THEN** 后端拒绝删除并返回未授权错误

### Requirement: 备份清理仅作用于同步时间戳备份

系统 SHALL 仅把名称符合同步时间戳格式的目录视为可管理的同步备份；`promote-*`、`prune-*`、`.lock` 与未知目录 MUST 不被清理，也不占用「保留最近 N 份」的名额。桌面端备份列表 SHALL 同样只列出同步备份目录。

#### Scenario: 混合目录清理

- **WHEN** 备份根目录同时存在多个同步时间戳目录与 `promote-*` / `prune-*` / 未知目录，用户执行保留最近 1 份的清理
- **THEN** 仅最旧的同步时间戳目录被删除；`promote-*`、`prune-*` 与未知目录原样保留，且不影响保留名额计算

#### Scenario: 备份列表过滤非同步目录

- **WHEN** 用户打开桌面端备份视图
- **THEN** 列表只展示同步时间戳备份目录，不显示提升备份与清理备份
