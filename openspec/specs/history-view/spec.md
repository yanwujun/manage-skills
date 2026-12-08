# history-view Specification

## Purpose
TBD - created by archiving change 2026-12-04-desktop-dark-theme-and-insights. Update Purpose after archive.

## Requirements

### Requirement: 版本历史查看

系统 SHALL 在技能详情抽屉提供「版本历史」入口，以新→旧时间线展示该技能的版本记录（版本号、来源、时间、hash 与备注），并允许查看相邻两版的双栏差异或单版本快照。

#### Scenario: 打开版本历史

- **WHEN** 用户点击技能详情中的「版本历史」
- **THEN** 抽屉展示该技能的时间线，默认选中最新一条并与前一版对比

#### Scenario: 没有历史

- **WHEN** 该技能没有任何历史记录
- **THEN** 抽屉显示「暂无历史记录」并提示执行扫描后自动记录

#### Scenario: 路径移动后查看

- **WHEN** 技能路径已变化、按路径找不到历史
- **THEN** 系统退回按技能名匹配并展示可用的历史记录

#### Scenario: 只读约束

- **WHEN** 用户浏览历史
- **THEN** 系统不提供升号、编辑或恢复操作
