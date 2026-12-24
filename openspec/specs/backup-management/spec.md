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

### Requirement: 桌面端从同步备份恢复

桌面端 SHALL 提供从同步时间戳备份恢复的界面与 API，支持全量恢复或按技能名单技能恢复；恢复前 MUST 校验备份名与 manifest 条目路径位于 `~/.manage-skills/backups` 内，并把恢复目标限制在已授权的 Agent 根或配置扫描根内；恢复 MUST 复用 core `restoreBackup`（含 sha256 校验、符号链接拒绝、pre-restore 自动备份与字节级写入）。

#### Scenario: 全量恢复

- **WHEN** 用户在备份视图选择一份同步备份并确认全量恢复
- **THEN** 系统先创建 pre-restore 备份，再按 manifest 恢复全部条目并展示成功/失败明细

#### Scenario: 单技能恢复

- **WHEN** 用户选择备份中的一个技能名执行恢复
- **THEN** 仅恢复该技能对应的条目，其它技能不受影响

#### Scenario: 非法备份或越界条目

- **WHEN** 备份名不符合同步时间戳格式，或 manifest 条目备份路径不在备份目录内，或原始路径不在授权根内
- **THEN** 系统拒绝恢复并返回明确错误，不写入任何文件

#### Scenario: 恢复入口与结果

- **WHEN** 同步结果显示本次备份目录
- **THEN** 结果页提供「恢复本次备份」入口，恢复后刷新备份列表与索引
