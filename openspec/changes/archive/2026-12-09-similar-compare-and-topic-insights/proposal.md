# Proposal

## Why

- 相似组目前只能看单个技能的元信息和两两分数，看不到两份 `SKILL.md` 的实际差异，用户仍需手动打开两个文件才能判断保留哪份。
- 技能、指令与记忆分散在多个目录，缺少一个入口回答「这些资产主要围绕什么主题」，概览页只给了数量。

## What Changes

- 相似组「两两相似度明细」每对增加「并排对比」：弹窗展示元信息对照（名称/来源/路径/版本/标签/描述/hash）与双栏正文差异，复用现有 `SideBySideDiff`；弹窗内可直接保留某一侧入队或标记不是重复。
- 新增桌面端「主题分布」视图：从技能（名称/描述/正文）、指令与记忆文件提取高频词生成词云，支持按资源类型与来源 Agent 过滤，点击词条列出包含它的文档并打开只读详情。
- 分词优先使用运行时内置的 ICU 分词（`Intl.Segmenter`），不可用时回退 2-gram；统计只在内存完成，不写盘、不改索引。

## Capabilities

### New Capabilities

- `topic-insights`：主题词提取、词云渲染与文档下钻。

### Modified Capabilities

- `similarity-review`：相似对并排对比与就地处置。

## Impact

- 桌面端新增：`features/insights/{InsightsView,WordCloud,cloud-layout,terms}.tsx|ts`、`features/similar/SimilarCompareDialog.tsx`。
- 桌面端修改：`App.tsx`（导航与渲染）、`store.ts`（新增 `insights` 视图键）、`features/similar/SimilarView.tsx`（对比入口）。
- 测试：`src/apps/desktop/test/terms.test.ts`。
- 文档：`docs/insights.md`（新增）、`docs/similarity.md`、`docs/desktop.md`、`docs/manual.md`。
- 不新增运行依赖；不改 core 相似度算法；不写任何技能文件。
