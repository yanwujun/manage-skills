# Tasks

## 1. 主题与外观

- [x] 1.1 新增 `src/apps/desktop/src/theme/{mode,create-theme,ThemeProvider}.ts(x)` 与 `public/theme-boot.js`；验证 `theme-mode.test.ts` 通过、启动脚本存储键与运行时一致
- [x] 1.2 `theme.css` 增加深色 token、差异高亮与系统兜底；`index.html` 引入启动脚本；`main.tsx` 改用 `AppThemeProvider`；验证 `npm run build -w @manage-skills/desktop` 通过且产物含 `theme-boot.js`
- [x] 1.3 设置页新增「外观」三档分段控件，侧栏底部图标循环切换；验证浅色/深色/跟随系统切换即时生效并持久化

## 2. 概览

- [x] 2.1 新增 `features/overview/{counts.ts,OverviewView.tsx}` 与导航首个入口；验证 `overview-counts.test.ts` 通过
- [x] 2.2 概览计数不触发相似度/向量计算；点击状态卡跳转技能列表并按路径聚焦

## 3. 审计与版本历史

- [x] 3.1 新增 `api/history.ts`、`features/audit/{audit-groups.ts,AuditView.tsx}`；五类分组与跳转聚焦；验证 `audit-groups.test.ts` 通过
- [x] 3.2 新增 `features/history/{history-model.ts,HistoryDrawer.tsx}`，接入技能详情「版本历史」；验证 `history-model.test.ts` 通过
- [x] 3.3 `store.ts` 增加 `auditFocus`，`SkillList` 支持聚焦横幅与清除筛选

## 4. 备份与差异报告

- [x] 4.1 新增 `api/backup.ts` 与 `features/backup/BackupView.tsx`；删除走 core `pruneBackups`，预览 + 二次确认；验证桌面端测试通过
- [x] 4.2 `src-tauri/src/main.rs` 新增 `remove_dir`（仅 `~/.manage-skills` 子目录）与 `grant_hub_dir`（会话级只读授权）；验证 `cargo check` 与 `npm run test:rust` 通过
- [x] 4.3 新增 `features/hub-diff/{service.ts,HubDiffView.tsx}`，本地 hub 对比与 md/json 导出；验证 `hub-diff-service.test.ts` 通过

## 5. 视觉精修

- [x] 5.1 侧栏分组与图标、卡片信息收敛（最多 3 标签 + `+N`，路径进悬浮提示）、详情补齐 symlink/分类
- [x] 5.2 技能列表骨架屏与两类空状态；只读资源空状态统一；分页条视觉对齐
- [x] 5.3 `ErrorBoundary` 与 `SideBySideDiff` 改用主题变量，深色下可读

## 6. 版本、文档与验证

- [x] 6.1 `Cargo.toml` 与 `tauri.conf.json` 升到 `0.2.0`，`Cargo.lock` 同步；`npm run check:desktop-version` 通过
- [x] 6.2 更新 `README.md`、`README.zh-CN.md`、`docs/desktop.md`
- [x] 6.3 运行 `npm run typecheck && npx vitest run src/apps/desktop && npm run lint && npm run test:rust` 全部通过
- [x] 6.4 浅色/深色两套截图评审（由 `scripts/screenshot-manual.mjs` 截图管线实拍，产物见 `docs/images/manual/13-settings-dark.png`、`14-overview-dark.png`）
