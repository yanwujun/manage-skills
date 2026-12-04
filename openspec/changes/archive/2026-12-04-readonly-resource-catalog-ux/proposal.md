# Proposal

## Why

技能列表已经具备搜索、来源筛选、分页与点击查看详情，但指令、记忆、MCP、Hooks、子代理五类只读资源仍是一个不分页、不可搜索、点不开的平铺列表。用户资源数量增长后只能整页滚动查找，也无法直接查看 MCP/Hooks 的配置原文——这与 `resource-catalog` 规格中「进入 MCP 列表并打开某一项展示配置内容」的要求不符。

## What Changes

- 五类只读资源视图补齐与技能列表一致的基础能力：关键词搜索（名称、完整路径、来源 Agent）、来源 Agent 筛选、结果计数、分页、点击打开只读详情抽屉。
- 详情抽屉展示文件名、来源 Agent、完整路径、大小、修改时间与文件原文；仅打开时读取文件，加载失败显示可读错误，不提供编辑或同步入口。
- 分页状态改为「页码按视图独立、每页条数全局共享」：从技能第 3 页切到 MCP 从第 1 页开始，返回技能仍是第 3 页；每页条数在一处切换后六类资源统一生效。
- 只有 1 页时隐藏每页条数与上一页/下一页控件，仅保留「共 N 条」；技能列表同步采用该行为。
- 搜索或来源筛选变化时，对应视图回到第 1 页。
- 明确不做：只读资源的状态筛选、标签面板、中文译文与「提升到仓库」（这些数据只读资源没有，规格也禁止同步与编辑）；不做 JSON 语法高亮、折叠或截断；不改扫描范围与排序规则。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `resource-catalog`：把「非同步类型只读」扩展到五类只读资源并补搜索、来源筛选与详情查看要求；调整「列表分页」为六类资源共用规则（页码按视图独立、每页条数共享、单页隐藏翻页控件）。

## Impact

- `src/apps/desktop/src/features/catalog/ReadOnlyView.tsx`：搜索、来源筛选、分页与详情入口。
- 新增 `src/apps/desktop/src/features/catalog/ResourceDetailDrawer.tsx`：只读资源原文抽屉。
- 新增 `src/apps/desktop/src/features/catalog/ListPagination.tsx`：六类资源共用的分页条（当前页/总页数/每页条数/上一页/下一页，单页隐藏翻页控件）。
- 新增 `src/apps/desktop/src/features/catalog/resource-filter.ts`：只读资源搜索与来源筛选纯函数，便于单测。
- 新增 `src/apps/desktop/src/features/catalog/resource-format.ts`：大小与修改时间格式化，供列表与详情抽屉共用。
- `src/apps/desktop/src/features/catalog/SkillList.tsx`：改用共用分页条，行为对齐单页隐藏。
- `src/apps/desktop/src/features/catalog/pagination.ts`：复用现有纯函数，不改变分页算法。
- `src/apps/desktop/src/store.ts`：页码按视图保存；新增五类只读资源的搜索词与来源筛选状态；每页条数保持全局单值。
- `src/apps/desktop/test/catalog-pagination.test.ts`：补「按视图页码独立」与「单页隐藏」相关纯函数用例。
- `docs/desktop.md`：补充五类只读资源的搜索、筛选、分页与详情行为。
