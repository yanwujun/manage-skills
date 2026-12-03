# Tasks

## 1. 核心对比能力

- [x] 1.1 新增 `src/packages/core/src/core/compare.ts`（`compareAgents`，按 Agent 聚合、按技能名匹配，输出仅左/仅右/共有、`sameContent` 与涉及实例），并从 core 入口导出；验证单测覆盖仅左、仅右、同内容、不同内容、单侧为空、同名多实例与 source/stale 过滤
- [x] 1.2 在 `src/packages/core/src/utils/text-diff.ts` 新增 `diffSideBySide`（LCS 行对齐，`same/added/removed/changed`，超 2000 行退化）；验证单测覆盖插入、删除、修改、尾部新增与退化路径

## 2. 审计口径调整

- [x] 2.1 `audit.ts` 的 `detectDrift` 改为 `severity: info` 的「跨根差异」，可同步计数移除 drift；CLI `buildSyncPlan` 保持不变；验证 audit 单测更新后通过，`docs/audit.md` 写明两处口径差异

## 3. 技能对比视图

- [x] 3.1 `store.ts` 与 `App.tsx` 将「同名冲突」导航改为「技能对比」，新增 Tab 状态（跨根清单 / 加载冲突）与左右 Agent 选择状态；验证 `npm run build -w @manage-skills/desktop` 通过
- [x] 3.2 新增 `features/compare/CrossRootCompareView.tsx`：左右 Agent 选择（默认技能数最多的两个）、搜索、三组清单与计数、共有项同内容不可点/不同内容可对比、单侧项可打开详情并标注来源侧；验证构建通过并在真实 192 条数据下手测切换 Agent 与搜索
- [x] 3.3 新增 `features/compare/SideBySideDiff.tsx`：双栏行号与差异高亮、栏头路径/mtime、默认同步滚动与同步开关、读取失败提示；验证构建通过并手测同内容与不同内容、长文件开关滚动

## 4. 冲突视图收敛

- [x] 4.1 `features/conflicts/conflicts.ts` 改为按 `agent + 技能名` 聚合，跨 Agent 同名不成组；验证单测覆盖跨根同名不再成组、同 Agent 同名仍成组
- [x] 4.2 `ConflictView.tsx` 并入「技能对比 → 加载冲突」Tab，使用 `SideBySideDiff` 替换单栏差异与「展开差异」按钮，冲突组展示完整路径；验证构建通过并手测选边、跳过与双栏展示

## 5. 文档与集成

- [x] 5.1 更新 `docs/desktop.md`（「技能对比」入口、跨根清单、单侧查看、双栏同步滚动）与 `docs/audit.md`（跨根差异信息级、不计入可同步项、CLI sync 口径差异）；验证文档与实际行为一致
- [x] 5.2 运行全量 `npx vitest run` 与桌面端构建；在 192 条真实索引下完成「选 Agent → 看差异 → 单侧查看 → 双栏对比 → 关闭保持状态」整链路手测