# Spec Delta

## ADDED Requirements

### Requirement: 来源与未审标记

系统 SHALL 在技能卡片与详情中展示技能来源：本机 Agent 实例显示 Agent 名，源仓库显示来源标签或 URL；`unreviewed` 技能显示未审标记。

#### Scenario: 来源技能卡片

- **WHEN** 用户浏览来自源仓库的技能
- **THEN** 卡片显示来源仓库标签与 `unreviewed` 标记（若未审）

#### Scenario: 本机技能卡片

- **WHEN** 用户浏览本机 Agent 技能
- **THEN** 卡片显示原 Agent 与实例来源，不显示源仓库标签

### Requirement: 按来源筛选

系统 SHALL 支持按来源筛选技能列表，来源选项包含本机各 Agent 实例与每个已接入源仓库。

#### Scenario: 筛选单个源

- **WHEN** 用户选择某个源仓库作为来源筛选
- **THEN** 列表只显示该源的技能，并显示结果数量

#### Scenario: 清除来源筛选

- **WHEN** 用户清除来源筛选
- **THEN** 列表恢复显示全部技能

## MODIFIED Requirements

### Requirement: 扫描刷新保留已有索引元数据

系统 SHALL 在执行 `scanAndSaveIndex` 前先读取现有 `~/.manage-skills/index.json` 并传入 `mergeScan(existing, records)`，确保扫描刷新不会清空用户的 `tagsAdded`、`tagsRemoved`、`stale`、`unreviewed` 与 `reviewedHash` 记录。

#### Scenario: 扫描刷新不丢标签

- **WHEN** 用户已为技能添加 sidecar 标签，随后点击「扫描刷新」
- **THEN** 刷新后的索引仍保留该技能的全部手工标签记录

#### Scenario: 扫描刷新不丢未审状态

- **WHEN** 索引中存在 `unreviewed` 技能，用户点击「扫描刷新」
- **THEN** 刷新后的索引仍保留该技能的 `unreviewed` 与 `reviewedHash`