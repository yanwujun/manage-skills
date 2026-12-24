# Spec Delta

## ADDED Requirements

### Requirement: 相似组与保留入队仅使用可同步技能

桌面端相似视图 SHALL 只用可同步记录构建正文读取、向量与相似度计算、标签面板和保留入队操作；保留入队时 MUST 再次拒绝不可同步的记录。

#### Scenario: 不可同步记录被排除

- **WHEN** 索引中存在 source、unreviewed 或 stale 记录
- **THEN** 相似组、标签统计与「保留并加入队列」均不包含这些记录，点击时也不会为其写入选边或归档意图
