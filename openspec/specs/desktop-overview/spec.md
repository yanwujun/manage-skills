# desktop-overview Specification

## Purpose
TBD - created by archiving change 2026-12-04-desktop-dark-theme-and-insights. Update Purpose after archive.

## Requirements

### Requirement: 概览首页

系统 SHALL 在主导航最顶部提供「概览」视图，展示技能总数、六类资源数量、同名加载冲突组数、待执行同步队列数、invalid/stale/unreviewed 技能数与索引生成时间，并提供进入审计与执行扫描刷新的入口。

#### Scenario: 打开概览

- **WHEN** 用户点击导航「概览」
- **THEN** 界面在一屏内展示上述计数与索引时间，且不启动相似度或向量计算

#### Scenario: 从概览跳转

- **WHEN** 用户点击「invalid / stale / unreviewed」状态卡
- **THEN** 界面切换到技能列表，仅显示对应路径并显示可清除的聚焦横幅

#### Scenario: 无索引

- **WHEN** 索引尚未生成
- **THEN** 概览显示「尚未生成索引」并提供「扫描刷新」按钮
