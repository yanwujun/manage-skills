# Spec Delta

## ADDED Requirements

### Requirement: 失效技能不进入同步计划

系统 SHALL 在生成同步计划时排除 `stale` 技能，并在 `excluded.stale` 统计数量、在预演摘要中报告「已失效技能 N 个」；stale 技能不得阻止在已消失的目标路径重新创建技能。

#### Scenario: 索引中保留的 stale 技能

- **WHEN** spoke 记录带 `stale: true` 且同路径文件已不存在
- **THEN** 该记录不进入同步计划条目，计划 `excluded.stale` 增加 1，预演提示已失效技能数量

#### Scenario: stale 技能路径重新同步

- **WHEN** hub 存在某技能且 spoke 侧仅有同路径的 stale 旧记录
- **THEN** 计划仍可生成正常的 create 条目，不被 stale 记录屏蔽

### Requirement: 同步资格判定统一导出

系统 SHALL 导出统一的记录同步资格判定：非法名称、stale、只读来源与未审技能均为不合格记录，桌面端冲突分组、同步队列与执行兜底 MUST 复用同一判定。

#### Scenario: 桌面队列排除不合格记录

- **WHEN** 桌面端收到包含 source、unreviewed 或 stale 技能的索引
- **THEN** 这些记录不进入冲突分组或同步队列，也不能作为选边来源或归档目标
