# Design

## Context

本次 change 旨在一次性闭环桌面端与测试门禁的 5 个明确 Bug（B1~B5）和 7 个已收敛的设计决策（Q1~Q7），涉及 `src/packages/core`、`src/apps/desktop`、`src/apps/desktop/src-tauri` 与 `scripts/test-in-docker.ps1`。

## Decisions

### 1. 扫描刷新保留索引元数据（B1）
- `src/apps/desktop/src/api/adapter.ts#scanAndSaveIndex` 执行扫描前调用 `loadIndex(fs, paths.index)` 读取既有索引（不存在时传 `null`），再执行 `mergeScan(existing, records)`，保证 `tagsAdded`、`tagsRemoved`、`stale` 完整保留。

### 2. 双端共享相似度配置 + 桌面端独立扫描根配置（B3、Q3、Q7）
- **共享配置**：在 `src/packages/core/src/storage/` 中新增相似度偏好读写（存 `~/.manage-skills/similarity-prefs.json` 或合并到 `config.json`），保存 `ignoredPairs: string[]` 与 `showThreshold: number`。CLI `audit` 与桌面端 `SimilarView` / `SettingsView` 共同读写。
- **桌面端专属配置**：`~/.manage-skills/desktop-settings.json` 保存 `allowedRoots: string[]`。Rust 后端启动时加载并在 `allow_root` / `remove_root` 时原子写回。

### 3. Tauri 后端安全加固（B2、B4、B5、Q4）
- 路径归一化函数 `normalize_path(path: &Path) -> PathBuf`：剥离 Windows `\\?\` 前缀、词法消解 `.` 与 `..`、在 Windows 上统一大小写比较。
- 读写分轨：
  - `allowed_read(path)`：允许默认 Agent 目录、用户持久化的 `allowedRoots`、以及 WSL 下匹配 `\\wsl$\<distro>\(home\<user>|root)\.(claude|cursor|codex|hermes)` 的路径。
  - `allowed_write(path)`：必须同时满足 `allowed_read(path)` 且满足以下之一：① 位于 `~/.manage-skills/` 下；② 文件名严格等于 `SKILL.md` 且非越界 symlink。
- 原子写临时文件名：`AtomicU64` 递增计数器 + `std::process::id()`，彻底消除并发碰撞。
- 移除 `src/main.rs` 未使用的 `Manager` import；`tauri.conf.json` 版本号对齐为 `0.0.1`。

### 4. 相似组改名副本单文件归档（Q1、Q6）
- `store.ts` 新增 `archiveTargets: Record<string, { keepPath: string; targetPath: string; skillName: string; instanceId: string; agent: AgentId }>`（或扩展 `selections`）。
- `queue.ts#buildSyncQueue` 将改名副本转换为 `action: 'archive'` 的 `SyncQueueItem`。
- `execute.ts#executeSyncQueue` 处理 `archive`：先 `copyFile` 到 `backupDir` 并增量写入 `manifest.json`，再调用 `removeFile(item.targetPath)` 移除单个 `SKILL.md`，不触碰父目录。

### 5. 5 类只读资源真实扫描（Q2）
- 在 `src/packages/core` 新增只读资源发现函数 `scanReadOnlyResources(fs, env)`，按 4 个 Agent 的标准路径扫描 `commands`、`memory`、`mcp`、`hooks`、`subagents`，返回 `{ type, agent, name, path, size, mtimeMs }[]`。
- 桌面端 `useDataStore` 保存只读资源列表，`App.tsx` 侧边栏展示真实计数，`ReadOnlyView.tsx` 渲染只读文件列表。

### 6. Docker 测试门禁优化（Q5）
- 新增 `Dockerfile.test`（基于 `node:20-alpine` 执行 `apk add --no-cache git`）。
- 改造 `scripts/test-in-docker.ps1`：自动构建本地镜像 `manage-skills-test:node20`，挂载命名卷 `manage-skills-node-modules:/app/node_modules`，容器内对比 `package-lock.json` 的 sha256 与 `/app/node_modules/.lockhash`，未变化时跳过 `npm ci`。
