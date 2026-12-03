# Proposal

## Why

技能列表目前只能看到截断描述，点击卡片仅切换高亮，没有查看 `SKILL.md` 全文的入口；192 条以上数据一次性滚动浏览也缺少分页定位。同时卡片边框颜色过浅，选中、悬停与普通态难以分辨。需要补齐查看、分页与视觉层级三处体验。

## What Changes

- 点击技能卡片打开只读详情面板（右侧抽屉），展示完整 `SKILL.md` 正文、路径、来源、标签与状态；加载失败时显示错误，不阻塞列表。
- 技能列表增加分页：默认每页 20 条，可切换 20/50/100；展示当前页与总数，支持上一页/下一页；搜索、筛选、标签变化时回到第 1 页。
- 卡片边框与选中态视觉增强：提高默认边框对比度，明确悬停与选中样式，保持现有信息密度。
- 明确不做：编辑技能内容、在详情中直接同步或提升、虚拟滚动与分页并存（分页后取消列表虚拟化）。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `resource-catalog`: 增加技能详情查看与列表分页要求，补充卡片边框与选中态的可辨识要求。

## Impact

- `src/apps/desktop/src/features/catalog/SkillList.tsx`：分页状态、切片渲染、筛选变化重置页码、详情面板挂载。
- 新增 `src/apps/desktop/src/features/catalog/SkillDetailDrawer.tsx`：读取并展示 `SKILL.md` 全文。
- `src/apps/desktop/src/features/catalog/SkillCard.tsx`：边框、悬停与选中态样式。
- `src/apps/desktop/src/theme.css`：补充边框对比度变量（如 `--msk-border-default`）。
- `src/apps/desktop/test/`：分页切片与页码重置的纯函数测试。
- 文档：`docs/desktop.md` 补充查看与分页行为。