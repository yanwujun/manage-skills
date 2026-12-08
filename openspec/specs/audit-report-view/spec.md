# audit-report-view Specification

## Purpose
TBD - created by archiving change 2026-12-04-desktop-dark-theme-and-insights. Update Purpose after archive.

## Requirements

### Requirement: 审计汇总页

系统 SHALL 提供独立「审计」视图，按 drift / dup / invalid / name-path-conflict / version-drift 五类展示检测结果数量与说明，并允许用户点击类别跳转到技能列表查看对应技能。

#### Scenario: 运行检测

- **WHEN** 用户进入审计视图
- **THEN** 系统读取最新索引与版本历史并展示五类计数，不计算相似组

#### Scenario: 跳转查看

- **WHEN** 用户点击某个数量大于 0 的类别
- **THEN** 界面切换到技能列表，仅显示该类别涉及的技能路径，并显示「正在查看审计结果」横幅

#### Scenario: 清除聚焦

- **WHEN** 用户关闭审计聚焦横幅或点击「清空筛选」
- **THEN** 列表恢复显示全部技能，并回到第 1 页

#### Scenario: 只读约束

- **WHEN** 用户查看审计结果
- **THEN** 系统不修改任何技能文件，版本升号仍由 CLI 执行
