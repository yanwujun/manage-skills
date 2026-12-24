# Tasks

## 1. 相似组并排对比

- [x] 1.1 新增 `features/similar/SimilarCompareDialog.tsx`：元信息对照表 + 复用 `SideBySideDiff`，支持保留任一侧入队与标记不是重复
- [x] 1.2 `SimilarView.tsx` 在两两明细加入「并排对比」入口，接入现有 `handleQueueKeep` / `ignorePair`；验证 `npm run typecheck` 通过

## 2. 主题分布

- [x] 2.1 新增 `features/insights/terms.ts`：去代码块/URL、英文整词、中文 ICU 分词（回退 2-gram）、停用词、单文档计数上限与聚合
- [x] 2.2 新增 `features/insights/cloud-layout.ts` 与 `WordCloud.tsx`：螺旋布局 + 矩形碰撞、字号按词频缩放、深浅色主题配色
- [x] 2.3 新增 `features/insights/InsightsView.tsx`：资源类型与 Agent 过滤、读取进度与失败提示、内存缓存、点词列出文档并打开详情
- [x] 2.4 `store.ts` 增加 `insights` 视图键与标签，`App.tsx` 增加导航与渲染分支
- [x] 2.5 新增 `src/apps/desktop/test/terms.test.ts` 覆盖分词、停用词、计数上限、来源分布与截断
- [x] 2.6 扩充内置中英文停用词；新增 `stopword-prefs.ts`，词条详情「忽略此词」写入 `~/.manage-skills/insight-stopwords.json`，支持管理恢复

## 3. 文档与验证

- [x] 3.1 更新 `docs/insights.md`（新增）、`docs/similarity.md`、`docs/desktop.md`、`docs/manual.md` 4.6/4.7
- [x] 3.2 `npm run typecheck`、`npx vitest run src/apps/desktop/test/terms.test.ts`、`npx eslint` 通过
- [x] 3.3 `scripts/screenshot-manual.mjs` 增加主题分布截图步骤，生成 `docs/images/manual/16-insights.png`
