# Tasks

## 1. 状态模型与纯函数

- [x] 1.1 改造 `src/apps/desktop/src/store.ts`：用 `pages: Partial<Record<ViewKey, number>>` + `setPage(view, page)` 替换单一 `page`；保留全局 `pageSize`，`setPageSize` 同时把所有视图页码重置为 1；新增按 `ReadOnlyResourceKind` 保存的 `resourceSearch` / `resourceSource` 及 setter（写入时重置该类别页码）；运行 `npx vitest run src/apps/desktop/test/catalog-pagination.test.ts` 通过，并确认 `useUiStore` 的类型编译无残留 `page` 引用。
- [x] 1.2 新增 `src/apps/desktop/src/features/catalog/resource-filter.ts`：导出纯函数 `filterResources(items, search, agent)`，按 `name`、`path`、`agent` 大小写不敏感匹配；新增 `src/apps/desktop/test/resource-filter.test.ts` 覆盖名称命中、路径命中、Agent 命中、agent 筛选与空关键词，运行 `npx vitest run src/apps/desktop/test/resource-filter.test.ts` 全绿。
- [x] 1.3 在 `src/apps/desktop/test/catalog-pagination.test.ts` 补用例：验证 `pageCount`/`clampPage` 在 1 页与多页边界的行为，以及每页条数变化后把页码重置为 1 的 store 行为；运行 `npx vitest run src/apps/desktop/test/catalog-pagination.test.ts` 通过。

## 2. 共用分页条与技能列表接入

- [x] 2.1 新增 `src/apps/desktop/src/features/catalog/ListPagination.tsx`：接收 `total/page/pageSize/onPageChange/onPageSizeChange`，展示「共 N 条 · 第 x / y 页」；`total` 不足 2 页时不渲染每页条数选择器与上一页/下一页；运行 `npm run build -w @manage-skills/desktop` 通过。
- [x] 2.2 改造 `src/apps/desktop/src/features/catalog/SkillList.tsx` 使用 `ListPagination` 与 `pages.skills`，删除内联分页 JSX；运行应用后确认技能列表分页行为不变，且关键词筛到 ≤20 条时翻页控件隐藏、换成「共 N 条」。

## 3. 只读资源列表能力

- [x] 3.1 改造 `src/apps/desktop/src/features/catalog/ReadOnlyView.tsx`：顶部加搜索框、来源 Agent 下拉（只列当前类别实际存在的 Agent）与「命中数 / 总数」，列表使用 `filterResources` + `paginateSkills` + `ListPagination`；运行应用后确认记忆 32 条分 2 页、按 `cursor` 搜索与选择 Cursor 筛选都实时生效并回到第 1 页。
- [x] 3.2 区分空状态：无任何资源显示「未发现资源」，筛选无命中显示「没有匹配的条目」并提供清空筛选的提示；运行应用后分别用空类别与无命中关键词验证两种文案。

## 4. 只读资源详情抽屉

- [x] 4.1 新增 `src/apps/desktop/src/features/catalog/ResourceDetailDrawer.tsx`：打开时调用 `readTextFile` 读取全文，加载中显示进度圈、失败显示错误；头部展示文件名、Agent、完整路径、大小、修改时间，正文等宽原文不截断；运行 `npm run build -w @manage-skills/desktop` 通过。
- [x] 4.2 在 `ReadOnlyView` 中接入抽屉：整行可点击并高亮当前项，关闭后页码、搜索与筛选保持不变；运行应用后确认点击 MCP 条目可看到配置原文，关闭抽屉后列表状态未重置。

## 5. 文档与整体验证

- [x] 5.1 更新 `docs/desktop.md`：在资源目录说明中补五类只读资源的搜索、来源筛选、分页与详情行为，并写明单页隐藏翻页与页码按视图独立；对照实现逐条核对文档描述。
- [x] 5.2 运行 `npm test`、`npm run lint` 与 `npm run build -w @manage-skills/desktop`，确认全部通过且无新增告警。
- [x] 5.3 在桌面端依次走查技能、指令、记忆、MCP、Hooks、子代理六个视图：分页/搜索/筛选/详情均可操作，切换视图后页码独立、每页条数共享，单页视图不出现翻页按钮。

## Workflow follow-up

- 评审通过后归档本 change（`openspec archive`），并同步主规格。
