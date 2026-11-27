# Proposal

## Why

桌面端初版已归档，但经过代码核查与红队盘问发现多处关键缺陷与体验断层：扫描刷新会覆盖已有标签、Windows 路径白名单因 `\\?\` 前缀失效且写权限粒度过宽、相似组改名副本无法真正入队去重、5 类只读资源计数硬编码为 `0`、设置页落入只读占位页，以及 Docker 测试容器缺少 `git` 导致门禁无法全绿。需要通过一次专项加固与打磨 change 一次性闭环这些高风险 Bug 与核心体验缺口。

## What Changes

- **扫描与持久化修复（B1、B3、Q7）**：
  - `scanAndSaveIndex` 扫描前先读取已有 `~/.manage-skills/index.json` 再调用 `mergeScan(existing, records)`，保留手工增删标签与 `stale` 记录。
  - 将 `ignoredPairs` 与 `similarityThreshold` 持久化到 `core` 管理的统一配置文件（双端共享，CLI `audit` 与桌面端共用）；桌面端专属的已授权扫描根持久化到 `~/.manage-skills/desktop-settings.json`。
- **Tauri 安全与稳定性加固（B2、B4、B5、Q4）**：
  - 统一剥离 Windows `\\?\` 扩展前缀、拦截 `..` 路径穿越段，并在写/删前检查 symlink 防止越界写入。
  - Rust 后端实行读写分轨硬限制：写/删命令仅允许操作 `SKILL.md` 或 `~/.manage-skills/` 下文件；WSL 白名单收紧到各发行版下的 Agent 目录。
  - 修复 `write_text_file_atomic` 并发临时文件名碰撞，清理未使用 import，同步 `tauri.conf.json` 版本号至 `0.0.1`。
- **相似组改名副本受控归档（Q1、Q6）**：
  - 在相似组选择保留某技能后，对同组其余不同名副本生成「归档（archive）」队列项：仅复制其 `SKILL.md` 到 `~/.manage-skills/backups/<timestamp>/` 并写入 `manifest.json`，再移除原 `SKILL.md`，支持一键恢复且不触碰父目录及附属文件。
- **5 类只读资源真实扫描与设置页（Q2、Q3）**：
  - 在 `core` 与桌面端补齐 `commands`、`memory`、`mcp`、`hooks`、`subagents` 的只读扫描与文件清单展示，消除侧边栏硬编码 `0`。
  - 实现桌面端「设置」视图：管理已授权扫描根、默认相似度阈值、已忽略相似对、`~/.manage-skills/` 路径与版本号。
- **Docker 测试门禁优化（Q5）**：
  - 新增 `Dockerfile.test`（基于 `node:20-alpine` 预装 `git`），改造 `scripts/test-in-docker.ps1` 自动复用镜像并按 `package-lock.json` 哈希缓存 `node_modules` 命名卷，实现 100% 全绿与秒级反馈。

## Capabilities

### New Capabilities

- `desktop-settings`: 桌面端设置管理、扫描根白名单持久化与双端共享的相似度偏好配置。

### Modified Capabilities

- `desktop-shell`: 补齐路径白名单持久化、Windows 路径规整、WSL 权限收紧与读写分轨硬限制。
- `resource-catalog`: 补齐 5 类非技能只读资源的真实扫描与列表展示，消除硬编码 `0`。
- `similarity-review`: 支持相似组改名副本以单文件 `SKILL.md` 归档方式入队，并与 `core` 共享忽略对及阈值配置。
- `sync-workspace`: 支持 `archive` 动作的预演、备份、`manifest.json` 记录与结果展示。

## Impact

- `src/packages/core`：新增 5 类只读资源扫描与双端共享的相似度偏好持久化（`ignoredPairs`、`similarityThreshold`）。
- `src/apps/desktop/src-tauri`：加固路径白名单、读写分轨校验、原子写并发安全与版本号同步。
- `src/apps/desktop/src`：修复 `scanAndSaveIndex`、新增 `SettingsView`、补齐 `ReadOnlyView` 真实数据、打通相似组归档入队。
- `Dockerfile.test` & `scripts/test-in-docker.ps1`：容器测试环境预装 `git` 与依赖缓存。
