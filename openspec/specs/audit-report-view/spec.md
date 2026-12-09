# audit-report-view Specification

## Purpose
TBD - created by archiving change 2026-12-04-desktop-dark-theme-and-insights. Update Purpose after archive.

## Requirements

### Requirement: 审计汇总页

系统 SHALL 提供独立「审计」视图，按 drift / dup / invalid / name-path-conflict / version-drift / unversioned 六类展示检测结果数量与说明，并允许用户点击类别跳转到技能列表查看对应技能；信息级类别（drift、dup、unversioned）SHALL 使用中性色，告警色只用于 invalid、name-path-conflict 与有 version 的 version-drift。

#### Scenario: 运行检测

- **WHEN** 用户进入审计视图
- **THEN** 系统读取最新索引、版本历史与抑制表并展示六类计数，不计算相似组

#### Scenario: 跳转查看

- **WHEN** 用户点击某个数量大于 0 的类别
- **THEN** 界面切换到技能列表，状态筛选框自动选中该审计类别，列表仅显示该类别涉及的技能路径

#### Scenario: 清除聚焦

- **WHEN** 用户在状态筛选框选择其它状态，或点击「清空筛选」
- **THEN** 列表恢复显示全部技能，并回到第 1 页

#### Scenario: 信息级配色

- **WHEN** 跨根差异、不同名同内容或未声明版本的数量大于 0
- **THEN** 对应卡片使用中性色，不使用告警色

#### Scenario: 已抑制结果

- **WHEN** 某条结果已被忽略
- **THEN** 该结果不出现在卡片计数与跳转路径中

#### Scenario: 只读约束

- **WHEN** 用户查看审计结果
- **THEN** 系统不修改任何技能文件，版本升号仍由 CLI 执行

### Requirement: 审计问题清单与处置动作

系统 SHALL 在审计视图提供逐条问题清单，展示类别、名称、原因、涉及路径与处理建议，并提供「忽略」「复制处理建议」「打开所在文件夹」三个动作；`invalid` 类别 SHALL 在卡片上展示损坏原因汇总。

#### Scenario: 查看问题清单

- **WHEN** 用户进入审计视图且存在检测结果
- **THEN** 清单按类别列出每条结果、涉及路径与处理建议

#### Scenario: 忽略结果

- **WHEN** 用户点击某条结果的「忽略」
- **THEN** 系统写入抑制表，该结果从清单与计数中消失，并在设置页可撤销

#### Scenario: 复制处理建议

- **WHEN** 用户点击「复制处理建议」
- **THEN** 该条目的建议文本（version-drift 为 `manage-skills version bump ...` 命令）被复制到剪贴板

#### Scenario: 打开所在文件夹

- **WHEN** 用户点击「打开所在文件夹」
- **THEN** 系统在文件管理器中打开该技能所在目录；路径不在读取授权范围内时拒绝并提示

#### Scenario: 损坏原因汇总

- **WHEN** `invalid` 类别存在多条结果
- **THEN** 卡片展示去重后的损坏原因摘要（如「NUL 损坏 ×1；缺少 frontmatter ×1」）
