# 任务清单：egm-followup-remediation

## 1. F-04 桌面端写入版本历史

- [x] 1.1 新增 `features/history/record.ts`，实现扫描/同步历史写入与存储路径（新增 features/history/record.ts）。
- [x] 1.2 接入 `scanAndSaveIndex` 与 `SyncView.onExecute`，失败转 warning（adapter.ts / SyncView.tsx）。
- [x] 1.3 补充桌面历史测试，覆盖首次扫描、重复扫描、内容变化、同步后不重复（history-record.test.ts 4 例通过）。

## 2. F-06 桌面端备份恢复

- [x] 2.1 桌面 FS 补 `lstat`，`api/backup.ts` 增加 manifest 解析、范围摘要与 `restoreDesktopBackup`（已完成）。
- [x] 2.2 恢复 FS 包装 `mkdirp`、`.lock` 独占锁、allowedRoots 来自可信来源（appPaths/config/discover/listAllowedRoots）。
- [x] 2.3 `BackupView` 增加恢复入口与恢复弹窗；`SyncView` 结果页增加「恢复本次备份」（RestoreBackupDialog.tsx / BackupView.tsx / SyncView.tsx）。
- [x] 2.4 补充桌面恢复测试（全量/单技能/pre-restore/越界/锁冲突/父目录；backup-restore.test.ts 9 例通过）。

## 3. F-07 WSL 实例探测

- [x] 3.1 Rust `list_wsl_distros` 返回 homes，兼容 `\\wsl$` 与 `\\wsl.localhost`（main.rs wsl_homes_for / list_wsl_distros）。
- [x] 3.2 core `PlatformEnv.wslHomes` 与 `discoverInstances` 支持 WSL home 实例；顺带修复 UNC 前缀归一化（types/index.ts、discover.ts、path.ts）。
- [x] 3.3 桌面 `scanAndSaveIndex`/`scanSkills` 与设置页接入 WSL homes；discover.test.ts 2 例、Rust WSL 2 例、wsl-scan.test.ts 1 例通过。

## 4. F-28 语义相近组补齐

- [x] 4.1 抽取共享成员卡片渲染，语义组提供并排对比、详情、保留并加入队列（SimilarView.tsx）。
- [x] 4.2 语义组参与标签过滤、顶部计数与空状态（visibleSemanticGroups / renderGroupMembers）。
- [x] 4.3 补充 similar 测试（similar.test.ts 4 例通过）。

## 5. F-33 读授权真实路径校验

- [x] 5.1 Rust `authorize_read` 词法 + 真实路径双层校验；`with_aliases` 补 `read_files` 父目录别名（main.rs / path_policy.rs）。
- [x] 5.2 `grant_hub_dir`/译文授权保存 canonical 别名并校验真实路径（main.rs）。
- [x] 5.3 core `realPathOf` 容错（scan.ts）；Rust path_policy 24 例、core scan/path 测试通过。

## 6. F-34 IPC 写权限收紧

- [x] 6.1 `path_policy.rs` 增加 manage 文件/目录写删白名单及测试（write_allows_only_whitelisted_files_under_manage_dir）。
- [x] 6.2 Rust 侧接入文件写、`create_dir`、`remove_dir`、`copy_file` 限制与 config scanRoots guard（main.rs）。
- [x] 6.3 新增 `pick_scan_root`/`remove_scan_root` 原生对话框命令，设置页切换调用并移除通用 `allow_root`/`remove_root`（main.rs / fs.ts / SettingsView.tsx / adapter.ts）。
- [x] 6.4 更新 `docs/desktop.md`、`docs/manual.md` 与规格口径。

## 7. F-35 embedding 端点策略

- [x] 7.1 新增 `embedding-endpoint.ts` 解析/判定/保存决策纯函数与测试（embedding-endpoint.test.ts 14 例通过）。
- [x] 7.2 `EmbeddingSettings` 接入策略，外部端点变更重新确认；CSP 补 `http://[::1]:*`（tauri.conf.json / tauri-csp.test.ts）。
- [x] 7.3 更新 embedding 文档（docs/desktop.md / docs/manual.md）。

## 8. F-36 git URL / rev 校验

- [x] 8.1 core 实现 `isValidGitUrl`（含 `allowFile`）与 `isSafeGitRevision`，`isRemoteHub` 复用；git-url.test.ts / hub-git.test.ts 通过。
- [x] 8.2 Rust `git_policy.rs` + `main.rs` 接入 URL/rev/协议限制/`git_status` 目录限制；`test:rust` 4 例通过并扩展 `test-path-policy.mjs`。
- [x] 8.3 CLI `git.ts`/`target.ts` 校验并加 `--`；桌面 `sources/service.ts` 与源设置校验；CLI/桌面相关测试通过。

## 9. 验证与文档

- [x] 9.1 更新 `docs/desktop.md`、`docs/manual.md`、`docs/similarity.md`、`docs/history.md`。
- [x] 9.2 已验证：build core、typecheck、lint、全量 vitest（82 文件 / 653 用例）、cargo check、test:rust（24 + 4 例）、openspec validate --strict（valid）。
