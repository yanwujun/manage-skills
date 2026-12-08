# Proposal

## Why

桌面端目前只有浅色主题，且布局与卡片信息密度多年未变；同时 core 已具备审计、版本历史、备份清理与 hub 差异报告能力，桌面端却只有 CLI 入口。用户需要一版可切换深色的视觉升级，并在桌面内直接消费这些只读能力。

## What Changes

- 新增浅色/深色/跟随系统三档主题：侧栏底部快捷切换、设置页「外观」完整选择；深色使用分层深灰底色，状态色与差异高亮单独取值。
- 视觉精修：侧栏分组与图标、技能卡片信息收敛（名称/描述/来源/状态 + 最多 3 个标签）、骨架屏与空状态、分页与抽屉样式对齐。
- 新增「概览」首页：技能与六类资源计数、同名冲突、待执行同步、invalid/stale/unreviewed 与索引时间；不触发向量计算。
- 新增「审计」页：五类检测分组，点击跳转技能列表并按路径聚焦。
- 技能详情新增「版本历史」抽屉：时间线 + 相邻两版双栏对比，只读，不提供升号。
- 新增「备份」页：列出 `~/.manage-skills/backups/`，预览后二次确认删除，默认保留 50 份。
- 新增「差异报告」页：选择本地 hub 目录运行 hub-and-diff，导出 markdown/JSON 到 `~/.manage-skills/reports/`；远程 git hub 仍用 CLI。
- 桌面版本升到 `0.2.0`。

## Capabilities

### New Capabilities

- `desktop-overview`：概览首页的计数口径与快捷入口。
- `audit-report-view`：桌面端五类审计汇总与跳转聚焦。
- `history-view`：技能版本历史的只读时间线与相邻版本对比。
- `backup-management`：桌面端备份列表、预览与清理。
- `hub-diff-view`：桌面端本地 hub 差异报告与导出。

### Modified Capabilities

- `desktop-settings`：增加「外观」三档主题偏好。
- `resource-catalog`：技能卡片信息收敛与空状态/骨架屏。

## Impact

- 前端：`src/apps/desktop/src/theme/**`、`public/theme-boot.js`、`theme.css`、`App.tsx`、`store.ts`、`features/{overview,audit,history,backup,hub-diff}/**`、`features/catalog/**`。
- 后端：`src-tauri/src/main.rs` 新增 `remove_dir` 与 `grant_hub_dir`，并让会话级 hub 授权参与读校验。
- 依赖：桌面端新增 `@mui/icons-material`。
- 文档：`README.md`、`README.zh-CN.md`、`docs/desktop.md`。