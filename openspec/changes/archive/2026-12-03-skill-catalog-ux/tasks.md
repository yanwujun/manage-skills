# Tasks

## 1. 分页

- [x] 1.1 新增 `src/apps/desktop/src/features/catalog/pagination.ts`（`DEFAULT_PAGE_SIZE`、`pageCount`、`clampPage`、`paginateSkills`）；验证新增单测覆盖空列表、整除、末页不足、越界页并通过
- [x] 1.2 在 `store.ts` 增加 `page`/`pageSize` 状态并接入 `SkillList.tsx`：移除虚拟滚动、增加每页条数选择与上一页/下一页，搜索/筛选/标签变化重置到第 1 页，越界自动钳制；验证 `npm run build -w @manage-skills/desktop` 通过，手测 192 条数据翻页、筛选重置与切换视图后页码保留

## 2. 技能详情

- [x] 2.1 新增 `src/apps/desktop/src/features/catalog/SkillDetailDrawer.tsx`：打开时读取并以等宽原文展示 `SKILL.md`（含 frontmatter），含加载态、错误态、元信息与关闭按钮，只读无操作入口；验证构建通过
- [x] 2.2 在 `SkillList` 点击卡片打开抽屉并保持选中态，关闭后页码与筛选不变；验证单测与 `tauri dev` 手测打开/关闭/加载失败（临时改路径）三种情况

## 3. 视觉与文档

- [x] 3.1 在 `theme.css` 增加边框变量并调整 `SkillCard` 默认/悬停/选中样式；验证浅色背景下三态肉眼可辨（截图核对）且行高不变
- [x] 3.2 更新 `docs/desktop.md`：补充卡片点击查看原文、分页规则、每页条数与页码保留规则；验证文档描述与实现一致

## 4. 集成验证

- [x] 4.1 运行全量 `npx vitest run` 与桌面端构建；在 192 条真实索引下确认分页、查看、关闭、筛选、选中态整链路无回归