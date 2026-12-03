# resource-catalog Specification

## Purpose
把散落在各 agent 实例中的六类资源变成可浏览、可筛选、状态可辨的目录视图，让用户一眼看清自己有哪些资产、哪些需要处理。

## Requirements

### Requirement: 六类资源总览

系统 SHALL 在主导航中展示技能、指令、记忆、MCP、Hooks、子代理六类资源及各自数量，并支持进入分类列表。

#### Scenario: 应用首页

- **WHEN** 用户打开应用并完成加载
- **THEN** 导航显示六类资源及计数，默认进入技能列表

#### Scenario: 某类资源为空

- **WHEN** 某一类资源在本机不存在
- **THEN** 该导航项显示 0 并可进入空状态页，不隐藏入口

### Requirement: 技能卡片列表

系统 SHALL 以卡片列表展示技能，包含名称、描述、来源 agent 与实例、状态标记与落地方式。

#### Scenario: 列表字段完整

- **WHEN** 用户浏览技能列表
- **THEN** 每张卡片可看到名称、描述摘要、来源、状态标记（如有）与 copy/symlink 标记

#### Scenario: 长描述截断

- **WHEN** 技能描述超过卡片宽度
- **THEN** 卡片内截断显示，详情视图可看全文

### Requirement: 搜索与筛选

系统 SHALL 支持按名称/描述关键词搜索，并按来源 agent、来源实例、状态、分类进行筛选，筛选结果实时更新。

#### Scenario: 关键词搜索

- **WHEN** 用户输入关键词
- **THEN** 列表只显示名称或描述匹配的技能，并显示结果数量

#### Scenario: 组合筛选

- **WHEN** 用户同时选择来源 Claude Code 与状态 drift
- **THEN** 列表显示同时满足两个条件的技能

### Requirement: 非同步类型只读

系统 SHALL 允许浏览记忆、MCP、Hooks、子代理四类资源，MUST NOT 提供编辑或同步入口，并明确标识「仅供查看」。

#### Scenario: 查看 MCP 配置

- **WHEN** 用户进入 MCP 列表并打开某一项
- **THEN** 展示其配置内容与来源，界面注明该类型不支持同步

#### Scenario: 尝试触发同步

- **WHEN** 界面渲染非同步类型资源
- **THEN** 不出现同步按钮或勾选入口

### Requirement: 状态标记

系统 SHALL 在列表中区分 invalid、drift、stale、失效链接与建议分类等状态，且同一技能可同时显示多个标记。

#### Scenario: 同时存在多种状态

- **WHEN** 某技能 frontmatter 损坏且为符号链接失效
- **THEN** 卡片同时显示 invalid 与失效链接标记

### Requirement: 大数据量浏览

系统 SHALL 在 500 条以上技能时保持列表滚动与筛选可用，不因全量渲染导致卡顿。

#### Scenario: 500 条技能

- **WHEN** 索引包含 500 条以上技能
- **THEN** 列表滚动流畅，输入筛选关键词后结果在可感知的短时间内更新

### Requirement: 5 类只读资源真实扫描与计数

系统 SHALL 扫描 4 个已注册 Agent 下的 `commands`、`memory`、`mcp`、`hooks`、`subagents` 五类只读资源，侧边栏显示真实计数，对应视图列出文件名称、来源 Agent、路径、大小与修改时间，且保持只读（无同步与编辑入口）。

#### Scenario: 展示真实只读资源列表

- **WHEN** 用户存在 `.claude/commands/` 或 `.cursor/rules/` 等非技能资源并打开对应视图
- **THEN** 侧边栏显示实际数量，视图列出所有已发现条目并保留「仅供查看，不支持同步或编辑」提示

### Requirement: 扫描刷新保留已有索引元数据

系统 SHALL 在执行 `scanAndSaveIndex` 前先读取现有 `~/.manage-skills/index.json` 并传入 `mergeScan(existing, records)`，确保扫描刷新不会清空用户的 `tagsAdded`、`tagsRemoved`、`stale`、`unreviewed` 与 `reviewedHash` 记录。

#### Scenario: 扫描刷新不丢标签

- **WHEN** 用户已为技能添加 sidecar 标签，随后点击「扫描刷新」
- **THEN** 刷新后的索引仍保留该技能的全部手工标签记录

#### Scenario: 扫描刷新不丢未审状态

- **WHEN** 索引中存在 `unreviewed` 技能，用户点击「扫描刷新」
- **THEN** 刷新后的索引仍保留该技能的 `unreviewed` 与 `reviewedHash`

### Requirement: 来源与未审标记

系统 SHALL 在技能卡片与详情中展示技能来源：本机 Agent 实例显示 Agent 名，源仓库显示来源标签或 URL；`unreviewed` 技能显示未审标记。

#### Scenario: 来源技能卡片

- **WHEN** 用户浏览来自源仓库的技能
- **THEN** 卡片显示来源仓库标签与 `unreviewed` 标记（若未审）

#### Scenario: 本机技能卡片

- **WHEN** 用户浏览本机 Agent 技能
- **THEN** 卡片显示原 Agent 与实例来源，不显示源仓库标签

### Requirement: 按来源筛选

系统 SHALL 支持按来源筛选技能列表，来源选项包含本机各 Agent 实例与每个已接入源仓库。

#### Scenario: 筛选单个源

- **WHEN** 用户选择某个源仓库作为来源筛选
- **THEN** 列表只显示该源的技能，并显示结果数量

#### Scenario: 清除来源筛选

- **WHEN** 用户清除来源筛选
- **THEN** 列表恢复显示全部技能
