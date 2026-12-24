# Spec Delta

## ADDED Requirements

### Requirement: 无效编码技能排除

系统 SHALL 在扫描 hub 时校验每个 `SKILL.md` 是否为有效 UTF-8；非法编码的技能 MUST 记入 `invalid` 列表（包含名称、路径与原因），MUST NOT 进入同步计划条目，并在计划预演摘要中报告被排除的编码无效技能数量。

#### Scenario: hub 含非法 UTF-8 技能

- **WHEN** hub 中某个技能的 `SKILL.md` 包含非 UTF-8 字节
- **THEN** 该技能不生成任何同步计划条目，hub 扫描结果 `invalid` 列表包含该技能及原因

#### Scenario: 预演报告编码无效技能数量

- **WHEN** 存在被排除的非法编码 hub 技能时查看计划预演
- **THEN** 输出包含「编码无效技能 N 个」，计划不因解码非法字节而中断
