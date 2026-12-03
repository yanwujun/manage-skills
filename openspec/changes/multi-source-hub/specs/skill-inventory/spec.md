# Spec Delta

## ADDED Requirements

### Requirement: 只读来源纳入索引

系统 SHALL 在扫描时把已确认源仓库的技能合并进 `~/.manage-skills/index.json`，条目记录 `origin: source`、`sourceId`、`sourceUrl` 与相对路径，并与本机 Agent 技能区分展示。

#### Scenario: 源技能进入索引

- **WHEN** 一个源仓库完成首次接入确认
- **THEN** 其技能以 `origin: source` 进入索引，携带 sourceId 与 sourceUrl

#### Scenario: 本机与来源同名技能

- **WHEN** 本机 Agent 与源仓库各有一个同名技能
- **THEN** 索引保留两条独立条目，不互相覆盖

### Requirement: 未审状态持久化

系统 SHALL 在索引条目中记录 `unreviewed` 与 `reviewedHash`；重复扫描、应用重启与标签刷新 MUST NOT 清除这两个字段。

#### Scenario: 扫描刷新保留未审状态

- **WHEN** 用户对已有 `unreviewed` 技能的索引执行一次扫描刷新
- **THEN** 该技能仍为 `unreviewed`，已审技能的 `reviewedHash` 不变

#### Scenario: 内容回到已审版本

- **WHEN** 某技能内容 hash 与 `reviewedHash` 相同
- **THEN** 该技能不再标记为 `unreviewed`

### Requirement: 源移除后的条目处理

系统 SHALL 在用户移除某个源时，把该源对应的索引条目标记为 `stale`，MUST NOT 静默删除条目或保留为可同步状态。

#### Scenario: 移除源仓库

- **WHEN** 用户从 `sources` 移除一个源
- **THEN** 该源原有条目标记为 `stale`，不再出现在可同步技能中

#### Scenario: 重新加入同一源

- **WHEN** 用户重新加入此前移除的同一 URL
- **THEN** 原有条目的 `stale` 标记被清除，已审 hash 继续复用