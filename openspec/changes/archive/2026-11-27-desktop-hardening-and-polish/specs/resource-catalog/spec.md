# Spec Delta

## Purpose

补齐桌面端 5 类非技能只读资源的真实扫描与列表展示，并修复扫描刷新时丢弃已有标签与 stale 状态的问题。

## ADDED Requirements

### Requirement: 5 类只读资源真实扫描与计数

系统 SHALL 扫描 4 个已注册 Agent 下的 `commands`、`memory`、`mcp`、`hooks`、`subagents` 五类只读资源，侧边栏显示真实计数，对应视图列出文件名称、来源 Agent、路径、大小与修改时间，且保持只读（无同步与编辑入口）。

#### Scenario: 展示真实只读资源列表

- **WHEN** 用户存在 `.claude/commands/` 或 `.cursor/rules/` 等非技能资源并打开对应视图
- **THEN** 侧边栏显示实际数量，视图列出所有已发现条目并保留「仅供查看，不支持同步或编辑」提示

### Requirement: 扫描刷新保留已有索引元数据

系统 SHALL 在执行 `scanAndSaveIndex` 前先读取现有 `~/.manage-skills/index.json` 并传入 `mergeScan(existing, records)`，确保扫描刷新不会清空用户的 `tagsAdded`、`tagsRemoved` 与 `stale` 记录。

#### Scenario: 扫描刷新不丢标签

- **WHEN** 用户已为技能添加 sidecar 标签，随后点击「扫描刷新」
- **THEN** 刷新后的索引仍保留该技能的全部手工标签记录
