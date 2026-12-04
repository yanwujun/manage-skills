# Design

## Context

见 `proposal.md` 的 Why。当前实现约束：

- `ReadOnlyView` 直接渲染 `useDataStore().readOnlyResources` 中按 `kind` 过滤后的全部条目，没有任何列表状态；`readOnlyResources` 的条目只有 `kind/agent/name/path/size/mtimeMs`。
- 分页纯函数（`pageCount` / `clampPage` / `paginateSkills`）已存在于 `features/catalog/pagination.ts`，技能列表已在使用。
- `uiStore` 目前只有单个 `page` / `pageSize`，且 `search` 与 `filters` 是技能专用；只读资源没有搜索、筛选状态。
- 技能详情抽屉 `SkillDetailDrawer` 依赖 `SkillRecord` 的 frontmatter、标签、译文与状态，与 `ReadOnlyResource` 数据结构差异大。

## Goals / Non-Goals

**Goals:**

- 五类只读资源获得与技能一致的可浏览性：搜索、来源筛选、计数、分页、详情。
- 分页状态模型能同时服务六类资源，且切换视图不串页。
- 分页条 UI 只维护一份，技能与只读资源行为一致。

**Non-Goals:**

- 不改变资源扫描范围、排序规则或 `ReadOnlyResource` 数据结构。
- 不为只读资源引入状态筛选、标签、译文、提升到仓库。
- 不对配置原文做语法高亮、折叠、按行截断或虚拟滚动。
- 不改动「技能对比」「相似组」「来源审阅」「同步队列」等治理视图。

## Decisions

### 1. 抽出共用分页条组件 `ListPagination`

新增 `features/catalog/ListPagination.tsx`，props：`total`、`page`、`pageSize`、`onPageChange`、`onPageSizeChange`。内部复用 `PAGE_SIZE_OPTIONS` / `pageCount` / `clampPage`；`total` 不足 2 页时不渲染每页条数选择器与翻页按钮，只显示「共 N 条」。

- 备选：在 `ReadOnlyView` 内复制一份技能的分页 UI。放弃原因：六处调用会出现六份相同逻辑，后续调整（如单页隐藏）要改六遍。
- 技能列表改为使用该组件，文案与行为保持现状，仅新增单页隐藏。

### 2. 分页状态按视图存页码、每页条数全局单值

`uiStore` 改为：

- `pages: Partial<Record<ViewKey, number>>`，默认空对象，读取时用 `pages[view] ?? 1`。
- `pageSize: number` 保持全局单值。
- `setPage(view, page)` 只更新该视图页码；`setPageSize(size)` 更新全局值并把所有视图页码重置为 1（避免其他视图保留一个在新条数下越界的页码）。
- 搜索、来源筛选、标签变化只重置当前视图页码。

备选：每页条数也按视图独立。放弃原因：用户明确要求「每页条数全局共享」，六类资源切换时无需重复设置。

### 3. 只读资源的搜索与来源筛选状态按类别保存

`uiStore` 新增：

- `resourceSearch: Partial<Record<ReadOnlyResourceKind, string>>`
- `resourceSource: Partial<Record<ReadOnlyResourceKind, AgentId | ''>>`

切换视图后返回时保留关键词与筛选，页码才有意义；搜索/筛选用 setter 同时把该类别页码重置为 1。筛选逻辑抽成纯函数 `filterResources(items, search, agent)` 放在 `features/catalog/resource-filter.ts`，匹配 `name`、`path`、`agent`（大小写不敏感），便于单测。

备选：用组件内 `useState`。放弃原因：`App` 按视图条件渲染，组件卸载即丢状态，返回时页码与筛选不一致。

### 4. 只读资源详情用独立组件 `ResourceDetailDrawer`

新增 `features/catalog/ResourceDetailDrawer.tsx`，props：`item: ReadOnlyResource | null`、`open`、`onClose`。打开时用 `readTextFile(item.path)` 读取全文，加载中显示进度圈，失败显示 `Alert`；头部展示文件名、Agent 标签、完整路径、大小与修改时间；正文使用与技能详情相同的等宽 `<pre>` 样式，不截断、不高亮。

- 备选：把 `SkillDetailDrawer` 泛化成同时接受两种记录。放弃原因：技能侧依赖 frontmatter、标签、译文与状态，强行合并会让两个模型互相妥协，收益低于两份各 100 多行的展示组件。
- 备选：先读取再打开抽屉。放弃原因：大文件会阻塞点击反馈，现有技能详情的「先开抽屉再加载」模式更稳。

### 5. 只读列表交互与空状态

`ReadOnlyView` 的列表项改为整行可点击（`ListItemButton`），点击打开详情并高亮当前行；保留路径、大小、时间与 Agent 标签。无资源与「筛选无命中」使用不同空状态文案，避免用户误以为资源没扫到。

### 6. 技能列表只做最小改动

`SkillList` 仅替换分页条为 `ListPagination` 并改用 `pages.skills`；搜索、筛选、标签、详情逻辑不动。

## Risks / Trade-offs

- [大文件] `.claude.json` 在部分机器可达数 MB，原文一次性渲染可能短暂卡顿 → 加载态与错误态已覆盖；不做分页或截断，按用户已确认的「全文展示」执行。
- [页码模型变更] 现有 `page` 字段被移除，若其他组件仍引用会编译失败 → 全仓只 `SkillList` 使用，改动集中，TypeScript 编译即可暴露遗漏。
- [单页隐藏] 技能列表在结果 ≤20 条时不再显示每页条数选择器，用户无法提前把每页条数调大 → 符合本轮确认的交互，且每页条数仍可在其他多页视图调整后全局生效。
- [每页条数变更重置所有页码] 用户在技能第 3 页时到 MCP 改每页条数，返回技能会回到第 1 页 → 视为可接受的确定性行为，避免越界页码。

## Migration Plan

纯桌面端前端改动，无数据迁移与配置变更；回滚即还原相关组件与 store 字段。