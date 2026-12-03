# Spec Delta

## MODIFIED Requirements

### Requirement: hub 布局自动识别

系统 SHALL 接受本地目录或 git 仓库作为 hub，并自动识别 `<name>/SKILL.md`、`skills/<name>/SKILL.md` 与 `kept/<name>/SKILL.md` 三种常见布局，优先级依次为 `skills/`、`kept/`、根目录。

#### Scenario: 根级布局

- **WHEN** hub 中技能位于 `<name>/SKILL.md`
- **THEN** 系统正确定位每个技能及其名称

#### Scenario: skills 子目录布局

- **WHEN** hub 中技能位于 `skills/<name>/SKILL.md`
- **THEN** 系统同样正确定位，不重复计数

#### Scenario: kept 子目录布局

- **WHEN** hub 中技能位于 `kept/<name>/SKILL.md`（目标权威仓库的落盘布局）
- **THEN** 系统正确识别该布局，`diff` 与 `sync plan --hub` 能读取提升后的技能