# Spec Delta

## ADDED Requirements

### Requirement: 生成物不计入审计

系统 SHALL 在构建审计报告时排除索引中标记为生成物的技能（如 Magpie 路由索引），MUST NOT 让其参与漂移、重复、同名冲突与相似分组，也不得计入审计计数。

#### Scenario: 路由索引不产生漂移

- **WHEN** 索引中存在带生成物标记的 `magpie-skills` 条目，且其内容随技能库更新
- **THEN** 审计报告不产生该条目的漂移或未审阅告警

#### Scenario: 路由索引不参与同名比较

- **WHEN** 某个真实技能与路由索引中的同名条目同时存在
- **THEN** 审计不把二者判为同名加载冲突或重复

#### Scenario: 审计计数排除生成物

- **WHEN** 桌面端审计页展示各分类计数
- **THEN** 计数不包含生成物条目，与 CLI `audit` 输出一致
