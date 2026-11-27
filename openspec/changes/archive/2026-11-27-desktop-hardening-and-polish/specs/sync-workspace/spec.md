# Spec Delta

## Purpose

扩展同步工作区支持 `archive` 动作的预演、备份、`manifest.json` 记录、结果统计与一键恢复。

## ADDED Requirements

### Requirement: 支持 archive 归档动作执行与恢复

系统 SHALL 在同步工作区支持 `archive` 动作：预演阶段单独展示归档计数与目标 `SKILL.md` 路径；执行阶段先将目标 `SKILL.md` 复制到 `~/.manage-skills/backups/<timestamp>/` 并增量写入 `manifest.json`，确认备份成功后再移除原 `SKILL.md`；结果页展示 `archived` 计数与可一键恢复命令。

#### Scenario: 执行归档并恢复

- **WHEN** 用户在预演确认后执行包含 `archive` 条目的同步队列
- **THEN** 原 `SKILL.md` 被备份至 `backups/<timestamp>/` 并记录到 `manifest.json`，随后原 `SKILL.md` 被移除且附属目录保持不变；通过恢复命令可将 `SKILL.md` 原样还原
