# Spec Delta

## MODIFIED Requirements

### Requirement: drift 检测

系统 SHALL 把跨 Agent 或跨实例的同名但内容不同的技能识别为信息级「跨根差异」，输出两侧 mtime、大小与差异摘要；此类差异不要求选边，也不计入可同步项。

#### Scenario: 跨 agent 同名漂移

- **WHEN** 两个 agent 实例下存在同名 SKILL.md 且内容 hash 不同
- **THEN** 报告输出一条信息级跨根差异，包含两侧 mtime、大小与差异摘要，不计入可同步项

#### Scenario: 同名同内容不算漂移

- **WHEN** 同名技能内容 hash 相同
- **THEN** 不产生跨根差异条目

#### Scenario: 同 agent 重名重路径

- **WHEN** 同一 agent 同一相对路径下存在重名技能
- **THEN** 仍按 name-path-conflict 检出，不归入跨根差异
