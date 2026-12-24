## ADDED Requirements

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
