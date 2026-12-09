# Proposal

## Why

本机盘点目前有两处硬缺口，导致「技能清单 = 全部技能」这一前提不成立：

1. `~/.agents/skills`（Codex/Cursor 共用的企业同步技能目录，本机 39 项）只被当作 Codex 的项目级目录，用户级扫描永远看不到；
2. `~/.cursor/skills` 下 11 个指向 Magpie 技能库的目录符号链接被 `readDir` 当作非目录跳过，扫描遍历不进入链接目标。

同时，桌面端 `scanAndSaveIndex` 不调用 `resolveScanRoots`，`config.json` 里的 `scanRoots` 在桌面端完全不生效，CLI 与桌面端对同一台机器给出不同的盘点结果。修复前必须先补齐底层文件系统能力，否则「按真实路径去重、防止链接环」无法实现。

## What Changes

- 桌面端 `scanAndSaveIndex` 读取 `config.json` 并应用 `resolveScanRoots`，与 CLI `scan` 使用同一套实例解析；桌面端「添加扫描根」同时写入共享 `config.json` 的 `scanRoots`，不再只写桌面端授权文件。
- 扫描递归跟随目录符号链接：进入链接目录前用 `realpath` 判定真实路径，已访问过的真实路径跳过（防环、防重复），条目记录 `link: "symlink"` 与 `linkTarget`。
- 新增底层能力 `FileSystemReader.realpath`（Node 与 Tauri 两侧实现），`FsEntry` 增加 `isSymbolicLink`（Node `Dirent` 与 Rust `read_dir` 均补齐）；测试用内存文件系统同步支持。
- 扫描跳过名为 `.skills` 的目录，避免 Magpie 路由包内的副本被当作独立技能重复盘点。
- 识别 Magpie 生成的技能路由索引（`magpie-skills`）为来源信息，条目标记为生成物；审计计数与相似度计算排除生成物，技能列表仍可见。
- 新增/补充规格：用户配置扫描根在桌面端与 CLI 行为一致、目录链接跟随与去重、生成物排除口径。

不引入中央技能库、路由器安装、市场或 lockfile 机制；技能目录仍是唯一事实来源。

## Capabilities

### New Capabilities

无。本次仅修正既有扫描、盘点与排除口径。

### Modified Capabilities

- `agent-discovery`: 用户配置扫描根（含 `~/.agents/skills`）在桌面端与 CLI 均生效；链接目录按真实路径去重，同一真实目录只产生一个实例或一组不重复的技能记录。
- `skill-inventory`: 扫描跟随目录符号链接并记录 `link` / `linkTarget`；按 `realpath` 去重并防环；跳过 `.skills/`；识别并标记 Magpie 路由生成物。
- `skill-audit`: 标记为生成物的技能不参与审计分组与计数。
- `similarity-detection`: 标记为生成物的技能不参与相似度候选与分组。
- `desktop-settings`: 通过「添加扫描根」授权的目录同时写入共享 `config.json` 的 `scanRoots`，重启后桌面端与 CLI 均扫描该目录。

## Impact

- 底层类型与实现：`src/packages/core/src/utils/fs.ts`（`FsEntry.isSymbolicLink`、`FileSystemReader.realpath`）、`src/packages/core/src/types/index.ts`（`SkillRecord.linkTarget`、生成物标记）、`src/apps/cli/src/io/node-fs.ts`、`src/packages/core/test/helpers/node-fs.ts`、`src/packages/core/test/helpers/memory-fs.ts`。
- 扫描引擎：`src/packages/core/src/core/scan.ts`（链接遍历、去重、`.skills` 跳过、生成物识别）。
- 实例解析：`src/packages/core/src/adapters/config.ts`（链接根去重）、`src/apps/desktop/src/api/adapter.ts`（应用 `resolveScanRoots`）。
- 桌面端：`src/apps/desktop/src-tauri/src/main.rs`（`read_dir` 暴露 `is_symlink`、新增 `realpath` 命令并注册）、`src/packages/core/src/storage/config-store.ts` 或新增配置写入函数（追加 `scanRoots`）、`src/apps/desktop/src/App.tsx`（添加扫描根流程）。
- 审计与相似度：`src/packages/core/src/core/audit.ts`、`src/packages/core/src/core/similarity.ts`。
- 本机数据：`~/.manage-skills/config.json` 增加 `~/.agents/skills` 的扫描根条目（本机配置，不进仓库）；索引需重新扫描一次以纳入 39 个技能与 11 个链接技能。
- 兼容性：索引新增字段均为可选，旧索引可直接读取；旧版本客户端读到新字段会忽略。
