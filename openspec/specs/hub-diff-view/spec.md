# hub-diff-view Specification

## Purpose
TBD - created by archiving change 2026-12-04-desktop-dark-theme-and-insights. Update Purpose after archive.

## Requirements

### Requirement: 本地 hub 差异报告

系统 SHALL 允许用户选择本地 hub 目录并运行 hub-and-spoke 对比，展示仅在 hub、仅在 agent 实例与同名不同内容三类结果；用户可将报告导出为 markdown 或 JSON。

#### Scenario: 选择 hub 目录

- **WHEN** 用户通过原生对话框选择本地 hub 目录
- **THEN** 该目录在本次会话内获得只读权限，且不加入扫描根

#### Scenario: 运行对比

- **WHEN** 用户点击「运行对比」
- **THEN** 系统扫描 hub 布局并与当前技能索引比较，展示三类结果与合计数量

#### Scenario: 导出报告

- **WHEN** 用户点击「导出 Markdown」或「导出 JSON」
- **THEN** 报告写入 `~/.manage-skills/reports/` 并显示完整路径

#### Scenario: 远程 hub

- **WHEN** 用户需要对比远程 git hub
- **THEN** 界面提示使用 CLI `manage-skills diff`，桌面端不执行克隆
