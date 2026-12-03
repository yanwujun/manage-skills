# Design

## Context

技能列表在 `SkillList.tsx` 中用 `@tanstack/react-virtual` 渲染全部筛选结果，`SkillCard` 点击只更新 `selected` 路径；`readTextFile` 已存在并用于冲突对比等场景，技能路径均属于已授权目录。卡片使用 MUI `Paper variant="outlined"`，边框颜色默认取主题 `divider`，与白底对比度偏低。

## Goals / Non-Goals

**Goals:**

- 点击卡片以只读方式查看完整 `SKILL.md` 原文，可关闭、不打断列表。
- 分页可定位、可切换每页条数，筛选变化回到第 1 页，会话内保留页码。
- 卡片默认/悬停/选中三态清晰可辨。

**Non-Goals:**

- 详情内编辑、同步、提升或打开外部编辑器。
- Markdown 渲染预览（本轮只展示原文）。
- 保留虚拟滚动（分页后一页最多 100 条，直接切片渲染）。
- 深浅色主题适配（当前仅浅色）。

## Decisions

### 决策 1：详情用右侧抽屉，展示原文

新增 `SkillDetailDrawer.tsx`，MUI `Drawer anchor="right"`（宽度约 520px）。打开时通过 `readTextFile(record.path)` 读取全文，`CircularProgress` 加载态、错误 `Alert`，正文用等宽字体 `pre` 展示原始文本（含 frontmatter），保留换行与缩进；不做 Markdown 渲染。抽屉头部展示名称、路径、来源、标签与状态；底部只放「关闭」。每次打开重新读取，避免展示旧内容。

替代方案：独立路由页面。放弃：会丢失列表筛选/分页上下文。

替代方案：列表内展开。放弃：长文会把卡片撑高，破坏分页与滚动体验。

### 决策 2：分页替换虚拟化，状态提升到 UI store

新增纯函数模块 `catalog/pagination.ts`：

- `DEFAULT_PAGE_SIZE = 20`，可选 `20 / 50 / 100`。
- `pageCount(total, pageSize)`、`clampPage(page, total, pageSize)`、`paginateSkills(skills, page, pageSize)`。

`SkillList` 移除 `useVirtualizer`，对 `filtered` 切片渲染。页码 `page` 与每页条数 `pageSize` 放入 `useUiStore`（仅内存，不持久化到磁盘），切换视图后返回仍保留；搜索、来源/状态筛选、标签变化时通过 `useEffect` 重置为第 1 页；结果数量变化导致当前页越界时钳制到最后一页。分页控件放在列表底部：每页条数选择、`第 x / y 页`、上一页/下一页（边界禁用）。

替代方案：组件本地状态。放弃：切换视图即重置，无法支持「翻页 → 看对比 → 回来继续」。

替代方案：分页与虚拟滚动并存。放弃：单页最多 100 条，虚拟化收益有限且状态组合复杂。

### 决策 3：视觉增强用独立边框变量

在 `theme.css` 增加：

- `--msk-border-default: #d0d7de`（默认卡片边框，替代过浅的 `#e2e6ea`）
- `--msk-border-strong: #8c959f`（悬停/强调）

`SkillCard` 使用 `sx`：默认 `borderColor: 'var(--msk-border-default)'`；悬停 `borderColor: 'var(--msk-border-strong)'` + 浅背景 `action.hover`；选中 `borderColor: 'primary.main'` 并加 `boxShadow: '0 0 0 1px'`，避免边框加粗造成布局抖动。信息密度与行高保持不变。

### 决策 4：保持键盘可达

卡片保留 `onClick`，同时补充 `role="button"`、`tabIndex=0` 与 `Enter/Space` 触发，抽屉支持 `Esc` 关闭（MUI Drawer 默认行为）。

### 决策 5：实现顺序

本变更先于 `cross-root-skill-diff` 实现；详情抽屉、分页与卡片交互作为跨根对比视图的复用基础。

## Risks / Trade-offs

- [大列表性能] → 每页最多 100 条直接渲染，500 条数据仍在可接受范围；筛选仍对全量数组做一次遍历。
- [详情读取权限] → 路径来自已扫描索引，均在授权目录内；读取失败展示错误而不是崩溃。
- [页码与筛选不同步] → 筛选变化强制重置 + 越界钳制双保险，测试覆盖越界页。
- [超长文件] → 详情区固定高度内滚动，不撑开页面。
- [边框颜色对比度] → 使用 `#d0d7de` 与选中 `primary.main`，实现后截图核对。

## Migration Plan

无数据迁移；桌面端发版后直接生效。