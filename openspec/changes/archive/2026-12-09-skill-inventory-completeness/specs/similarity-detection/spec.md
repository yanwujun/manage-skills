# Spec Delta

## ADDED Requirements

### Requirement: 生成物不参与相似度

系统 SHALL 在相似度检测时排除索引中标记为生成物的技能，MUST NOT 让路由索引与其副本产生候选对、相似组或高置信近似重复。

#### Scenario: 路由索引与真实技能同名

- **WHEN** 索引同时包含真实技能与带生成物标记的 `magpie-skills` 路由索引
- **THEN** 相似度结果不出现由路由索引参与的任何技能对

#### Scenario: 生成物不影响缓存摘要

- **WHEN** 仅路由索引内容变化后再次计算相似度
- **THEN** 参与计算的技能集合不变，结果与变化前一致
