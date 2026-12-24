# 设计：EGM 后续批次整改

## 设计原则

- 复用 core 既有实现（历史检测、备份恢复、扫描发现），桌面端只做适配与界面接线。
- 安全边界在 Rust 命令层和 core 纯函数层双重收口；策略做成可单测纯模块。
- 不改变既有数据格式与 CLI 默认行为；`file://` 仅在桌面策略中拒绝。

## 各问题设计

### F-04 桌面端写入版本历史

新增 `src/apps/desktop/src/features/history/record.ts`：

- `historyStorageFor(manageSkillsDir, historyPath)` 生成 `{ historyPath, blobsDir }`。
- `recordScanHistory(fs, storage, records)`：读取既有历史，调用 core `detectHistoryChanges(records, history, { cause: 'scan' })`，再用 `persistHistoryEntries` 写 blob 与 jsonl。
- `recordSyncHistory(fs, storage, queue, results)`：只取 `created`/`updated` 结果对应的 `targetPath`，构造最小记录并写 `cause: 'sync'`；`archive`/`skipped`/`failed` 不写。

`scanAndSaveIndex` 在 `refreshIndex` 后调用扫描历史，历史写入失败转 warning 不影响索引返回。`SyncView.onExecute` 必须先写 `cause: sync` 历史再刷新索引，避免被记成 `scan`。桌面 `createDesktopFs` 复用 core 历史存储；Rust 写白名单允许 `history.jsonl` 与 `blobs/<sha256>.md`。

### F-06 桌面端备份恢复

- 桌面 FS 补 `lstat`（复用 Rust `stat` 的符号链接元数据语义）。
- `api/backup.ts` 增加 `readBackupManifest`、`summarizeRestoreScope`、`restoreDesktopBackup(name, { skillName? })`：
  - 备份名必须是同步时间戳格式且无路径分隔符；
  - manifest 校验 entries 字段与 `backupPath` 位于当前备份目录内；
  - `allowedRoots` 仅来自 `appPaths`、`loadConfig + resolveScanRoots(discoverInstances(...))`、`listAllowedRoots()`，不得从 manifest 推导；
  - 恢复 FS 包装 `mkdirp`：父目录已存在且是目录则跳过，不在 `~/.manage-skills` 内则返回明确错误；
  - 恢复前使用 `backups/.lock` 独占锁，`finally` 释放；
  - 调用 core `restoreBackup` 返回 `RestoreReport`。
- UI：`BackupView` 每行提供「恢复…」；`SyncView` 结果页提供「恢复本次备份」并保留复制 CLI 命令。恢复弹窗支持全量/单技能、确认 pre-restore 备份、展示明细并刷新。

### F-07 WSL 实例探测

- Rust `list_wsl_distros` 返回 `{ name, reachable, homes }`：优先 `\\wsl$`，回退 `\\wsl.localhost`；对每个发行版枚举 `home/<user>` 与 `root`；重复前缀去重；不可达发行版仍返回空 homes。
- core `PlatformEnv` 增加可选 `wslHomes?: string[]`；`discoverInstances` 为每个 WSL home 以 `os: 'wsl'` 探测各 adapter 全局根，复用同一去重集合与 `pathExists`。
- 桌面 `scanAndSaveIndex` 与 `scanSkills` 调用 `listWslDistros()` 构造 `wslHomes`；设置页展示探测到的发行版。WSL 路径读取授权沿用既有 `is_wsl_agent_path`（仅 Agent 目录），写入沿用「授权范围内 `SKILL.md`」既有规则。

### F-28 语义相近组补齐

- 抽取共享成员卡片渲染与两两明细渲染，词法与语义分组的成员都支持详情、保留并入队、待归档状态。
- 语义分组参与 `filterGroupsByTags`，并纳入顶部计数与空状态判断。
- 语义分组 pair 行提供「并排对比」，复用 `SimilarCompareDialog` 与 `handleQueueKeep`。

### F-33 读取真实路径校验

- `authorize_read`：先校验词法路径可读（含 hub grant），再 `resolve_path` 解析真实路径，要求解析后同样可读（或位于 hub grant 真实别名）。链路越界返回明确中文错误。
- `Policy::with_aliases` 将 `read_files`（`.claude.json`）解析并收纳其父目录真实别名；`can_read` 允许真实别名根，但拒绝 `.claude.json` 自身指向外部。
- `grant_hub_dir` 同时保存规范化路径与 canonical 别名；译文授权读取/写入校验真实路径，拒绝 `.json` 链接越界。
- core `scan.ts` `realPathOf` 捕获 `realpath` 失败并回退规范化路径，避免单个越界链接导致整次扫描失败。

### F-34 IPC 写权限收紧

- `path_policy.rs`：
  - 新增 `can_write_manage_file`：仅允许已知 manage 文件、`backups/.lock`、`backups/<同步时间戳>/<单段安全文件名>`、`reports/hub-diff-*.(md|json)`、`vectors/<安全文件名>.jsonl`；拒绝 `desktop-settings.json`、`target/**`、`.git/**`、`cache/**`、未知目录、`promote-*`/`prune-*`。
  - 文件写/删：manage 内走上述白名单；manage 外仍仅允许读授权范围内的 `SKILL.md`。
  - 新增 `can_create_dir`：仅允许 manage 根、`backups`、`backups/<同步时间戳>`、`reports`、`vectors`；git/受控复制内部使用独立 helper，避免打断 `cache/sources` 与 `target`。
  - `can_remove_dir`：仅允许删除 `backups/<同步时间戳>` 目录本身，拒绝 backups 根、`promote-*`/`prune-*`、符号链接；`can_exclusive_lock` 仅允许 `backups/.lock`。
- 新增 Rust 命令 `pick_scan_root`/`remove_scan_root`：用原生目录对话框选择，由 Rust 原子更新 `desktop-settings.json` 与 `config.json.scanRoots`（保留其它字段，config 损坏时拒绝覆盖）；移除通用 `allow_root`/`remove_root` 的 JS 可调用性。设置页改调新命令。
- `write_text_file_atomic`/`write_file_atomic_bytes` 对 `config.json` 增加 guard：新内容 `scanRoots` 与磁盘现有值不一致时拒绝，防止渲染层改写扫描根；`copy_file` 拒绝把 `config.json`/`desktop-settings.json` 作为目标。
- 同步更新 `docs/desktop.md` 与规格，删除「写操作仅限四类」失实表述。

### F-35 embedding 端点策略

新增 `src/apps/desktop/src/features/settings/embedding-endpoint.ts`：

- `parseEmbeddingEndpoint(raw)`：trim、URL 解析，仅 `http:`/`https:`；本机例外严格为 `http:` 且 hostname 精确为 `localhost`/`127.0.0.1`/`::1`（IPv6 需 CSP 支持 `http://[::1]:*`，同步更新 `tauri.conf.json` 与 CSP 测试）；其它情况必须 `https:`；返回 `{ url, isLocal, endpointKey }`。
- `decideRemoteSave(saved, next)`：非法 URL 返回 error；关闭远程直接 save；外部消费首次启用或已启用后切换到不同规范化端点返回 confirm；相同端点返回 save。

`EmbeddingSettings` 保存已保存快照与草稿，状态标签按已保存端点展示；外部端点变更先弹确认，取消不写盘。

### F-36 git URL / rev 策略

- core 新增 `isValidGitUrl(value, { allowFile? })`（默认 `allowFile: true` 保持 CLI）与 `isSafeGitRevision(value)`：仅允许 `https/http/ssh/git` 与严格 `git@host:path`；拒绝空白/控制字符/反斜杠/前导 `-`/未知 scheme。`isRemoteHub` 复用同一校验。
- Rust 新增 `git_policy.rs`：`is_allowed_git_url`（桌面拒绝 `file://`）、`is_safe_rev`；`run_git` 设置 `GIT_ALLOW_PROTOCOL=https:http:ssh:git:file`（桌面 clone 前已拒绝 file，保留内部 pull 需要？——实现为 `https:http:ssh:git`，桌面无 file 需求）；`git_source_clone` 先校验 URL；`git_source_diff` 校验 rev 并加 `--`；`git_status` 限定 `cache/sources` 或 `target` 子目录。
- CLI `git.ts`：clone 前校验 URL 且加 `--`，diffNames 校验 rev 且加 `--`；`target.ts` 显式校验。
- 桌面 `sources/service.ts` 导出 `assertDesktopGitUrl`，addSource 在写配置前校验（`allowFile:false`）；目标仓库保存前校验；Rust 作为最终防线。
- 扩展 `scripts/test-path-policy.mjs` 同步编译运行 `git_policy.rs` 测试。

## 备选方案

- **只做 TS 侧校验**：否决，渲染层被攻破或直接调 Tauri 命令仍可绕过；采用 TS + Rust 双层。
- **F-34 保留 `allow_root` 由前端传任意目录**：否决，与「系统文件选择器显式授权」规格冲突；改为 Rust 对话框命令。
- **F-35 靠 `startsWith('http://localhost')` 修补**：否决，子串/前缀匹配可被 `localhost.evil` 绕过；改为 URL 解析 + 精确 hostname。

## 风险与缓解

- 白名单遗漏真实写入点会导致功能失败：实现前对照全部 `writeTextFileAtomic/writeFileAtomicBytes/createDir/removeFile/removeDir` 调用点与测试。
- Rust 原生对话框在主线程阻塞：命令声明为 `async`，使用 `tauri_plugin_dialog` 回调 + oneshot channel。
- WSL UNC 访问慢：逐个发行版枚举失败即按不可达处理，不重试、不阻塞其它实例。
- 桌面历史写入失败不能影响主流程：统一捕获转 warning。
