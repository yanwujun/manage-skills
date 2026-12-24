# Proposal

## Why

EGM 评审「下一批」剩余 5 项涉及同步安全、失效数据泄漏与历史快照误删：

- **F-05**：桌面端同步执行直接按队列写盘，缺少计划后的 hash 复核、共享执行锁与路径/符号链接门禁；计划生成后文件被改或并发执行时可能静默覆盖。
- **F-03**：桌面冲突分组与同步队列未排除只读来源、未审与 stale 技能，后端还允许写入 `cache/sources` 源缓存，可能覆盖源仓库缓存或把未审内容同步到 Agent。
- **F-08**：索引中消失的技能保留为 `stale` 后，审计、同步计划与 hub diff 等消费入口未统一排除，会出现幽灵问题项；同时缺少显式清理 stale 的入口。
- **F-09**：备份清理把所有子目录按名称倒序当成同步备份，`promote-*` / `prune-*` 等目录会挤占保留名额，导致真正的同步备份被误删。
- **F-16**：历史清理读取评测结果的字段仍是旧版 `fromHash` / `toHash`，实际 `EvalResult` 为 `from.hash` / `to.hash`，导致仍被评测引用的快照被误回收；损坏的评测文件也被静默忽略。

## What Changes

- **桌面同步执行门禁（F-05）**：Rust 新增独占创建写入命令；桌面执行器与 CLI 共用 `backups/.lock` 执行锁；执行前校验来源/目标 hash、目标最新时跳过、符号链接与路径根拒绝、只读源缓存拒绝，失败或中断后释放锁，备份 manifest 记录 hash。
- **同步资格统一（F-03）**：core 导出统一排除判定（stale / source / unreviewed / 非法名称）；桌面冲突分组、同步队列、相似视图与执行兜底统一使用，队列条目携带来源/目标根目录；Rust 路径策略将 `~/.manage-skills/cache/sources` 设为只读。
- **stale 统一排除与清理（F-08）**：core 提供 active record helper；audit、sync plan（含 `excluded.stale` 与预演提示）、hub diff、tagging/translation 等消费入口排除 stale；索引新增 `pruneStaleRecords`；CLI `scan --prune-stale` 显式清理并输出计数。
- **备份清理只作用于同步备份（F-09）**：core 新增 `isSyncBackupName`，仅时间戳命名的同步备份参与保留/清理；桌面备份列表同样只列同步备份；`promote-*` / `prune-*` / 未知目录不删除也不占 keep 名额。
- **评测引用正确保护（F-16）**：历史清理优先解析 `from.hash` / `to.hash`，兼容旧 `fromHash` / `toHash`；评测目录存在不可读/损坏/深度截断时保守不删除任何 blob，并在结果中报告跳过原因。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `sync-execution`: 桌面同步执行增加 hash 复核、原子锁、路径/符号链接/只读源缓存门禁与备份 hash。
- `sync-plan`: stale 技能排除并报告；同步资格判定统一导出。
- `hub-diff-report`: hub diff 排除 stale spoke 记录。
- `backup-management`: 备份列表与清理仅针对同步时间戳备份目录。
- `skill-version-history`: 评测引用按真实结构解析，不可读评测文件时保守保留快照。
- `conflict-resolution` / `similarity-review` / `sync-workspace`: 桌面端统一排除不可同步记录，队列与执行传递根目录并强化兜底。
- `desktop-settings`: 源缓存目录只读，禁止普通写入/删除覆盖。
- `skill-audit`: 审计排除 stale 记录，并提供显式清理入口。

## Impact

- 核心包：`core/sync.ts`、`core/records.ts`、`core/audit.ts`、`core/hub.ts`、`core/tagging.ts`、`storage/index-store.ts`、`storage/translation-store.ts`、`core/backup.ts`、`core/history.ts`、`core/index.ts`。
- CLI：`cli.ts`、`commands/scan.ts`。
- 桌面端：`src-tauri/src/main.rs`、`src-tauri/src/path_policy.rs`、`api/fs.ts`、`api/backup.ts`、`demo/backend.ts`、`features/sync/queue.ts`、`features/sync/execute.ts`、`features/conflicts/conflicts.ts`、`features/similar/SimilarView.tsx`。
- 测试：core 的 backup / history / sync-plan / audit / hub / store / tagging / translation；desktop 的 conflicts / sync-queue / archive-flow / e2e-flow / source-service 与 helper；Rust 单元测试。
- 文档：`docs/sync.md`、`docs/desktop.md`、`docs/manual.md`（按需同步）。
