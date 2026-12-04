# Design

## 主题

- 偏好三档：`system` / `light` / `dark`，存 `localStorage` 键 `manage-skills:theme`；CLI 共享配置不参与。
- 首帧由 `public/theme-boot.js` 在 `<head>` 阻塞执行，读偏好或系统 `prefers-color-scheme` 后写 `<html data-theme>`。该脚本为同源普通脚本，CSP 无需放宽，也不使用内联脚本。
- 运行时由 `AppThemeProvider` 监听 `matchMedia('(prefers-color-scheme: dark)')`，`system` 模式下实时跟随；MUI 主题由 `create-theme.ts` 按解析结果创建。
- `theme.css` 是自定义色值的唯一来源：浅色/深色两套 token，另保留未设置 `data-theme` 时的系统兜底。
- 深色底色为 `#0d1117` / `#161b22`，边框 `#30363d`；纯黑不使用（对比过强、层次无法区分）。

## 概览

- 只读索引与资源列表：技能数、六类资源数、同名冲突组数、同步队列数、invalid/stale/unreviewed 计数、索引时间。
- 相似组数量不展示：计算需 Web Worker 且耗时数十秒，会破坏首屏。

## 审计

- 复用 core `buildAuditReport(records, { history })`；不传 `similarityGroups`，因此「相似」不计入本页。
- 五类固定分组：drift / dup / invalid / name-path-conflict / version-drift。
- 点击类别写入 `auditFocus`（路径集合）并切到技能列表；列表顶部横幅可清除。

## 版本历史

- 入口在技能详情抽屉，按路径取历史；路径无记录时退回按技能名聚合。
- 时间线按新→旧排序；选中第 N 条时与第 N+1 条对比，最后一条只展示单份快照。
- 快照从 `~/.manage-skills/blobs/<hash>.md` 读取；不做升号与编辑。

## 备份

- 列表来自 `~/.manage-skills/backups/`；删除复用 core `pruneBackups`，桌面端补 `FileSystem.removeDir` → Tauri `remove_dir`。
- `remove_dir` 额外限制只能删除 `~/.manage-skills` 内的子目录，不能删除该目录本身或 Agent 目录。
- 删除前必须 dry-run 预览并二次确认；保留份数默认 50。

## 差异报告

- 桌面端只支持本地 hub 目录：原生对话框选择后调用 `grant_hub_dir`，仅本次会话授予只读权限，不加入扫描根。
- 报告通过 `buildHubDiff` 生成，导出到 `~/.manage-skills/reports/`（已在写授权范围内），不新增任意路径写权限。
- 远程 git hub 的克隆与拉取继续由 CLI 承担。

## 视觉

- 新增 `@mui/icons-material`，按需引入。
- 卡片默认只显示名称、描述、来源、状态与最多 3 个标签；路径进入悬浮提示与详情，`copy/symlink` 与分类进入详情。
- 列表首次加载显示骨架屏；无数据与筛选无命中给不同空状态与「清空筛选」。