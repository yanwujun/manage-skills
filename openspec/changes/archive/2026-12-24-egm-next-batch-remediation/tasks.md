# Tasks

## 1. F-05 桌面同步执行安全

- [x] 1.1 Rust `path_policy.rs` 增加只读目录（`~/.manage-skills/cache/sources` 及别名真实路径），`can_write` 拒绝源缓存但允许 clone/pull 创建目录；补充 `source_cache_is_read_only_but_clone_dirs_are_allowed` 单测；`npm run test:rust` 通过。
- [x] 1.2 Rust `main.rs` 新增并注册 `write_text_file_exclusive`（原子独占创建、已存在返回 false、失败清理半成品）；`api/fs.ts`、`demo/backend.ts` 接入；`npm run typecheck` 通过。
- [x] 1.3 `features/sync/execute.ts` 执行前复核来源/目标 hash、目标最新跳过、符号链接与路径根拒绝、只读源缓存拒绝，与 CLI 共用 `backups/.lock` 独占锁并在 `finally` 释放，manifest 条目记录 hash；`sync-execution-desktop.test.ts` 覆盖正常更新与 manifest hash、来源/目标后改跳过、目标最新跳过、锁冲突、符号链接、越界与只读源缓存；运行该测试通过。
- [x] 1.4 更新 `docs/sync.md` 桌面执行安全边界与 manifest hash 说明。

## 2. F-03 同步资格统一与源缓存只读

- [x] 2.1 core `sync.ts` 导出 `syncRecordExclusionReason`（非法名称 → stale → source → unreviewed），`buildSyncPlan` 复用它；`conflicts.ts` 使用统一判定；`conflicts.test.ts` 补充 source/unreviewed 用例并通过。
- [x] 2.2 `features/sync/queue.ts` 过滤不可同步记录，条目携带 `sourceRoot` / `targetRoot`，冲突与归档双方均须合格；`sync-queue.test.ts` 补充不合格记录与根目录用例并通过。
- [x] 2.3 `features/similar/SimilarView.tsx` 在路径索引、正文读取、向量与 worker 输入、TagPanel 与入队兜底中统一排除不合格记录；更新 `docs/desktop.md`。
- [x] 2.4 `docs/desktop.md` 记录 `cache/sources` 只读与不可同步记录的排除范围。

## 3. F-08 stale 统一排除与显式清理

- [x] 3.1 新增 `core/records.ts`（`isActiveRecord` / `filterActiveRecords`）并由 `core/index.ts` 导出；audit、hub diff、tagging、translation 待翻译清单排除 stale；对应 `audit.test.ts`、`hub.test.ts`、`tagging.test.ts`、`translation-store.test.ts` 用例通过。
- [x] 3.2 `buildSyncPlan` 排除 stale、新增 `excluded.stale` 计数与预演提示「已失效技能 N 个」，stale 不阻止同路径重新创建；`sync-plan.test.ts` 用例通过。
- [x] 3.3 `storage/index-store.ts` 新增 `pruneStaleRecords`（损坏索引拒绝写入、无 stale 不重写）；`store.test.ts` 覆盖移除 stale、无 stale 不重写与损坏索引保护并通过。
- [x] 3.4 CLI `scan` 新增 `--prune-stale`，摘要输出 `stalePruned` 与「清理过期 N」；`cli/test/scan.test.ts` 覆盖默认保留与显式清理并通过。

## 4. F-09 备份仅针对同步时间戳目录

- [x] 4.1 core `backup.ts` 导出 `isSyncBackupName`，`pruneBackups` 仅同步时间戳目录参与保留计数与删除；`backup.test.ts` 覆盖混合目录与名称识别并通过。
- [x] 4.2 桌面 `api/backup.ts` `listBackups` 复用同一判定；`backup-list.test.ts` 验证只列同步备份与 `fileCount` / `mtimeMs` 并通过。
- [x] 4.3 更新 `docs/desktop.md`、`docs/manual.md` 备份列表与清理说明。

## 5. F-16 评测引用保护与保守回收

- [x] 5.1 core `history.ts` 新增 `extractEvalHashes`，优先 `from.hash` / `to.hash`，兼容 `fromHash` / `toHash` 与 `summary`；`history.test.ts` 覆盖真实结构与旧字段兼容并通过。
- [x] 5.2 `collectEvalRefs` 将不可读/损坏/深度截断评测文件计入 `unreadable`；`purgeSkillHistory` 在存在不可读结果时跳过全部 blob 回收并返回 `skippedBlobReclaim` / `unreadableEvalFiles`；`history.test.ts` 覆盖损坏与数组 JSON 保守跳过并通过。
- [x] 5.3 CLI `history purge` 输出跳过回收提示；更新 `docs/history.md`、`docs/audit.md`。

## 6. 集成验证

- [x] 6.1 运行 `npm run build -w @manage-skills/core` 与 `npm run typecheck` 通过。
- [x] 6.2 运行 `npm run lint` 通过。
- [x] 6.3 在 `src/apps/desktop/src-tauri` 运行 `cargo check` 通过，运行 `npm run test:rust`（23 passed）通过。
- [x] 6.4 运行 `npx vitest run` 全量通过（记录用例数与失败项为 0）。
- [x] 6.5 运行 `openspec validate egm-next-batch-remediation --strict` 通过，复核文档与实现一致。

## Workflow follow-up

- 实现完成并验证后，按 OpenSpec 归档流程将 delta specs 合并回 `openspec/specs/` 并检查主规格验证通过。
