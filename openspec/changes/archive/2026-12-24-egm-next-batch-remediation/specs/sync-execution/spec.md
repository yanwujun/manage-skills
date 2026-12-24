# Spec Delta

## ADDED Requirements

### Requirement: 桌面同步执行一致性复核与共享锁

系统 SHALL 在桌面端执行同步队列前校验来源与目标文件 hash 与计划快照一致：来源或目标在计划后被修改时跳过该条目并报告原因，目标已是最新时跳过；目标为符号链接、目标位于只读源缓存或路径不在对应根目录内时 MUST 拒绝。桌面端与 CLI MUST 共用 `~/.manage-skills/backups/.lock` 原子执行锁；锁已存在时拒绝整批执行且不写入任何目标文件，执行结束或异常 MUST 释放锁。

#### Scenario: 计划后来源被修改

- **WHEN** 队列生成后、执行前来源技能文件被外部修改
- **THEN** 对应条目状态为 skipped 并说明文件已被修改，目标文件不被覆盖，其余条目继续执行

#### Scenario: 目标已是最新

- **WHEN** 目标文件内容 hash 已等于来源文件内容 hash
- **THEN** 该条目跳过写入并记录 skipped，不生成多余备份

#### Scenario: 并发执行被锁拒绝

- **WHEN** `backups/.lock` 已存在（另一桌面端或 CLI 同步正在执行）
- **THEN** 本次执行抛出已有同步任务的错误，不覆盖锁文件、不写入任何目标文件

#### Scenario: 目标为符号链接或位于只读源缓存

- **WHEN** 目标路径是符号链接，或位于 `~/.manage-skills/cache/sources` 下
- **THEN** 该条目结果为 failed 且不修改链接目标或源缓存内容

### Requirement: 桌面备份记录保留 hash

桌面端同步覆盖前写入的备份 manifest SHALL 为每条备份记录写入内容 hash，以便后续恢复校验。

#### Scenario: 备份 manifest 含 hash

- **WHEN** 桌面同步覆盖已有目标文件并写入 manifest
- **THEN** manifest 对应条目包含基于原始备份字节计算的 sha256 hash
