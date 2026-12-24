# Spec Delta

## ADDED Requirements

### Requirement: 来源扫描对非 UTF-8 容错

系统 SHALL 在扫描源仓库时对 `SKILL.md` 做严格 UTF-8 校验；非法编码的技能 MUST 以 `invalid` 状态进入扫描结果并附带原因，扫描过程 MUST NOT 因解码失败中断或抛出异常。LICENSE 候选中非 UTF-8 的文件 MUST 跳过，继续检查其余候选。

#### Scenario: 源仓库含非法 UTF-8 技能

- **WHEN** 源仓库某个技能的 `SKILL.md` 不是有效 UTF-8
- **THEN** 该技能以 `invalid` 状态返回且带有非 UTF-8 原因，其他技能仍正常扫描

#### Scenario: LICENSE 候选包含非法字节

- **WHEN** 源仓库的 LICENSE 文件不是有效 UTF-8
- **THEN** 该文件被跳过，扫描不崩溃；没有其他合法候选时 LICENSE 声明为未识别
