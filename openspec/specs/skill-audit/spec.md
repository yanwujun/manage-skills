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

系统 SHALL 检出 frontmatter 缺失、YAML 损坏、文件内容损坏（NUL 填充、空白、非 UTF-8 编码）、读取失败、符号链接失效，以及 description 超出目标 agent 限制的技能，并按损坏原因给出对应的处理建议。

#### Scenario: NUL 填充文件

- **WHEN** 技能文件内容全部为 NUL 字节
- **THEN** 报告列出一条 invalid，原因为 `nul`，建议说明编辑无法修复、需从副本恢复或确认后删除

#### Scenario: 空白文件

- **WHEN** 技能文件内容为空或仅含空白字符
- **THEN** 报告列出一条 invalid，原因为 `empty`

#### Scenario: 非 UTF-8 文件

- **WHEN** 技能文件字节序列不是有效 UTF-8
- **THEN** 报告列出一条 invalid，原因为 `encoding`，建议转码为 UTF-8 后重新扫描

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

系统 SHALL 仅对历史中声明过 `version` 的技能检出「内容已变化但 version 未变」，判定以该路径当前 version 段的第一条历史为基线；从未声明 `version` 的变更 MUST NOT 计入 `version-drift`。

#### Scenario: 内容变化但版本未变

- **WHEN** 某技能在当前 version 段内，最新内容 hash 与该段第一条历史不同
- **THEN** 审计报告列出一条 `version-drift`

#### Scenario: 内容与版本同时变化

- **WHEN** 某技能内容 hash 与 version 都相对上一条历史发生变化
- **THEN** 不产生 `version-drift`

#### Scenario: 版本号缺失

- **WHEN** 某技能内容已变化且 frontmatter 没有 `version`
- **THEN** 不产生 `version-drift`，改由 `unversioned` 信息级条目报告

#### Scenario: 首次收录不产生漂移

- **WHEN** 某技能尚无历史基线（首次收录）
- **THEN** 不产生 `version-drift`

#### Scenario: 扫描摘要提示数量

- **WHEN** 扫描完成后存在 `version-drift`
- **THEN** 终端摘要显示该数量，提示用户执行版本升号

### Requirement: unversioned 检测

系统 SHALL 把「从未声明 version 且内容相对首条历史发生变化」的技能列为信息级 `unversioned`，不计入待处理，也不提供自动升号建议。

#### Scenario: 未声明版本的技能内容变化

- **WHEN** 某技能历史中没有任何 `version`，最新内容 hash 与首条历史不同
- **THEN** 报告列出一条 `unversioned`，说明内容已变化且从未声明版本

#### Scenario: 未声明版本但内容未变

- **WHEN** 某技能历史中没有 `version`，最新内容 hash 与首条历史相同
- **THEN** 不产生 `unversioned`

### Requirement: 审计抑制

系统 SHALL 支持把单条审计结果标记为已忽略，并持久化到 `~/.manage-skills/audit-suppressions.json`；抑制 key MUST 由类别与全部参与 side 的 `path#hash` 组成，任一文件内容变化后该 key 自动失效。CLI `audit` 与桌面端 SHALL 使用同一份抑制表与同一计数口径。

#### Scenario: 忽略单条结果

- **WHEN** 用户忽略一条审计结果
- **THEN** 该结果不再出现在报告与类别计数中，且不修改任何技能文件

#### Scenario: 内容变化后重新报出

- **WHEN** 被忽略结果的任一 side 文件内容发生变化
- **THEN** 原抑制 key 不再匹配，该结果重新出现在报告中

#### Scenario: 抑制表损坏

- **WHEN** `audit-suppressions.json` 不存在、为空或 JSON 损坏
- **THEN** 审计按无抑制处理并给出告警，不阻断报告生成

#### Scenario: 撤销忽略

- **WHEN** 用户撤销某条忽略
- **THEN** 该结果立即回到报告与计数中，CLI 下次 `audit` 同样可见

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

### Requirement: 审计排除失效记录并提供清理入口

系统 SHALL 在审计中排除 `stale` 记录，避免报告已不存在的技能问题；索引存储 SHALL 提供显式清理 stale 记录的能力；CLI `scan --prune-stale` SHALL 在扫描合并后清理 stale 并输出清理数量，未指定该选项时保持原有保留行为。

#### Scenario: stale 记录不产生审计问题

- **WHEN** 索引中包含已标记 `stale` 的记录
- **THEN** 该记录不参与漂移、重复、无效、相似或版本漂移检测

#### Scenario: 显式清理 stale

- **WHEN** 用户执行 `manage-skills scan --prune-stale`
- **THEN** 扫描结果中不再包含 stale 记录，摘要报告本次清理的数量
