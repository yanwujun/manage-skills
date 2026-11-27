# Tasks

## 1. Docker 测试门禁优化（Q5）

- [x] 1.1 新增 `Dockerfile.test`（基于 `node:20-alpine` 预装 `git`），更新 `scripts/test-in-docker.ps1` 自动构建/复用镜像并按 `package-lock.json` 哈希缓存 `node_modules` 命名卷
- [x] 1.2 运行 `.\scripts\test-in-docker.ps1 -Task all`，验证包含 `hub-git.test.ts` 在内的全部测试套件 100% 通过（exit code 0）

## 2. Core 层：共享相似度配置与 5 类只读资源扫描（Q2、Q7）

- [x] 2.1 在 `src/packages/core` 实现双端共享的相似度偏好持久化（`ignoredPairs`、`showThreshold`），并接入 CLI `audit` 读取该配置，补充单测
- [x] 2.2 在 `src/packages/core` 实现 `scanReadOnlyResources` 扫描 4 个 Agent 的 `commands`、`memory`、`mcp`、`hooks`、`subagents` 只读资源，补充单测

## 3. Tauri 后端安全与稳定性加固（B2、B4、B5、Q4）

- [x] 3.1 修复 `src/apps/desktop/src-tauri/src/main.rs` 路径归一化（剥离 Windows `\\?\` 前缀、拦截 `..` 穿越）、收紧 WSL 白名单到各发行版 Agent 目录，并持久化用户授权扫描根到 `~/.manage-skills/desktop-settings.json`（支持 `list_allowed_roots` / `remove_root`）
- [x] 3.2 在 Rust 后端实现读写分轨硬限制（写/删命令仅允许 `~/.manage-skills/` 内文件或非越界 symlink 的 `SKILL.md`）、使用原子递增序号修复 `write_text_file_atomic` 并发碰撞、清理未使用 `Manager` import，并同步 `tauri.conf.json` 版本号至 `0.0.1`
- [x] 3.3 补充 Rust 单元测试覆盖 Windows `\\?\` 匹配、`..` 路径穿越拒绝、非 `SKILL.md` 写拒绝与 WSL 非 Agent 目录拒绝

## 4. 桌面端功能修复与视图完善（B1、B3、Q1、Q2、Q3、Q6）

- [x] 4.1 修复 `src/apps/desktop/src/api/adapter.ts#scanAndSaveIndex` 先读已有索引再 `mergeScan`，验证扫描刷新保留 `tagsAdded` / `tagsRemoved` / `stale`
- [x] 4.2 接入 5 类只读资源真实扫描与侧边栏真实计数，完善 `ReadOnlyView.tsx` 展示只读文件清单（保持无同步/编辑入口）
- [x] 4.3 实现 `SettingsView.tsx` 并接入 `App.tsx` 的 `settings` 视图（展示数据目录、版本号、已授权扫描根查看/移除、默认相似度阈值、已忽略相似对查看/撤销）
- [x] 4.4 打通相似组改名副本单文件归档入队与执行（`SimilarView.tsx` → `queue.ts` → `execute.ts` → `SyncView.tsx`），支持 `archive` 预演、备份写 `manifest.json`、移除单文件 `SKILL.md` 与一键恢复
- [x] 4.5 桌面端启动时加载共享相似度偏好（`ignoredPairs` / `showThreshold`），变更时自动持久化

## 5. 全量验证与归档

- [x] 5.1 补充桌面端单测与端到端测试（覆盖扫描保留标签、改名副本归档与恢复、5 类只读资源扫描、共享偏好持久化），通过 `.\scripts\test-in-docker.ps1 -Task all` 全绿验证
- [x] 5.2 全部任务完成后执行 `openspec archive desktop-hardening-and-polish`
