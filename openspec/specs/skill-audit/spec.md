# skill-audit Specification

## Purpose
在不裁决、不自动修改的前提下，检出存量技能中的漂移、重复、无效与命名冲突，让用户拿到可逐条处理的报告。

## Requirements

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

### Requirement: dup 检测

系统 SHALL 检出不同名但内容完全相同的技能，并给出合并建议。

#### Scenario: 不同名同内容

- **WHEN** 两个技能名称与路径不同但内容 hash 相同
- **THEN** 报告列出一条 dup，标注可合并对象

### Requirement: invalid 检测

系统 SHALL 检出 frontmatter 缺失、YAML 损坏，以及 description 超出目标 agent 限制的技能。

#### Scenario: Hermes description 超长

- **WHEN** Hermes 技能 description 超过 60 字符上限
- **THEN** 报告列出一条 invalid，指出超限字段与所属 agent

#### Scenario: 解析失败归类

- **WHEN** 技能 frontmatter 无法解析
- **THEN** 报告列出一条 invalid，并指出文件路径与失败原因

### Requirement: name-path-conflict 检测

系统 SHALL 检出同一 agent 内重名重路径的技能，并解释其加载影响。

#### Scenario: 同 agent 重名冲突

- **WHEN** 同一 agent 目录下存在两份同名技能导致加载冲突
- **THEN** 报告列出一条 name-path-conflict，并提示其中一份可能无法加载

### Requirement: 只报告不裁决

系统 SHALL 只输出检测结果与建议动作，MUST NOT 自动删除、合并或修改任何技能。

#### Scenario: 审计不修改文件

- **WHEN** 用户执行 `audit`
- **THEN** 所有技能文件内容与 mtime 保持不变

#### Scenario: 为 sync 预留引导

- **WHEN** 审计发现 drift 或 dup
- **THEN** 报告末尾输出「检测到 N 处可同步项」的引导信息，为后续 sync 能力预留入口

### Requirement: 报告脱敏

系统 SHALL 默认在审计报告中不输出技能正文，只输出元数据、hash 与 diff 统计。

#### Scenario: 默认报告

- **WHEN** 用户执行 `audit` 且未要求完整内容
- **THEN** 报告不含技能正文内容

#### Scenario: 含密钥的技能

- **WHEN** 技能文件内含疑似凭据
- **THEN** 默认报告不会将其正文暴露到终端或文件输出中

### Requirement: version-drift 检测

系统 SHALL 检出「内容已变化但 frontmatter version 未变」的技能，并在审计报告中列为 `version-drift`；判定以该路径当前 version 段的第一条历史为基线（同一版本段内内容与基线不同即视为漂移）。扫描摘要与审计报告 SHALL 标出该类条目数量。

#### Scenario: 内容变化但版本未变

- **WHEN** 某技能在当前 version 段内，最新内容 hash 与该段第一条历史不同
- **THEN** 审计报告列出一条 `version-drift`

#### Scenario: 内容与版本同时变化

- **WHEN** 某技能内容 hash 与 version 都相对上一条历史发生变化
- **THEN** 不产生 `version-drift`

#### Scenario: 版本号缺失

- **WHEN** 某技能内容已变化且 frontmatter 没有 version 字段
- **THEN** 审计报告列出一条 `version-drift`，提示补充版本号

#### Scenario: 首次收录不产生漂移

- **WHEN** 某技能尚无历史基线（首次收录）
- **THEN** 不产生 `version-drift`

#### Scenario: 扫描摘要提示数量

- **WHEN** 扫描完成后存在 `version-drift`
- **THEN** 终端摘要显示该数量，提示用户执行版本升号
