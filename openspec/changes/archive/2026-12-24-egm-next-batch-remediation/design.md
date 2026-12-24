# Design

## F-16 评测引用保护

- `extractEvalHashes(parsed)` 识别对象，优先读取 `from.hash` / `to.hash`，兼容旧字段 `fromHash` / `toHash`，并兜底 `summary.from.hash` / `summary.to.hash` 中的字符串。
- `collectEvalRefs` 返回 `{ refs, unreadable }`：目录不存在视为无引用；`readDir` 失败、深度截断（>4 层）、JSON 解析失败、非对象结果均计入 `unreadable`。
- `purgeSkillHistory` 仍可重写被清理的历史，但只要 `unreadable.length > 0` 就保守跳过全部 blob 回收，返回 `skippedBlobReclaim` 与 `unreadableEvalFiles`；CLI 输出提示。正常无不可读时按真实 `EvalResult` 引用保留快照。

## F-09 备份分类

- `isSyncBackupName(name)` 仅匹配同步时间戳目录名（`YYYY-MM-DD...` / `YYYYMMDD...` 等以年月日开头，排除 `promote-*`、`prune-*`、`.lock` 与未知目录）。
- `pruneBackups` 先过滤同步目录再排序保留；非同步目录不计入 total，也永不删除。
- 桌面 `listBackups` 使用同一判定，避免把提升/清理备份混入同步备份列表；写入路径保持兼容不改。

## F-08 stale 排除与清理

- 新增 `isActiveRecord` / `filterActiveRecords`（`!record.stale`）。
- 消费入口统一排除 stale：`buildAuditReport`、`buildSyncPlan`（并新增 `excluded.stale` 计数与预演「已失效技能 N 个」）、`buildHubDiff`、`tagCounts` / `filterByTags`、`collectPendingTranslations`。
- `pruneStaleRecords(fs, path, now)`：索引错误时抛错不写；过滤 stale 后原子保存并返回移除数量；无 stale 时不重写。
- CLI `scan --prune-stale`：在合并扫描结果后过滤 stale 再保存，摘要新增 `stalePruned`，文本输出「清理过期 N」。保留默认不清理由用户显式选项控制。

## F-03 同步资格与源缓存只读

- core 导出 `syncRecordExclusionReason(record)`，顺序：非法名称 → stale → source → unreviewed；`buildSyncPlan` 复用并保持既有 `excluded` 结构（stale 不加入 `excludedByName`，避免阻止在已消失路径重新创建）。
- 桌面 `buildConflicts` 使用该判定；`buildSyncQueue` 先过滤合格记录，冲突选边与归档只接受合格双方，条目新增 `sourceRoot` / `targetRoot`。
- 桌面 `SimilarView` 用合格记录构建 `recordsByPath`、正文读取、向量与 similarity worker 输入、TagPanel；`handleQueueKeep` 首行防御性拒绝不合格记录。
- Rust `Policy` 增加只读目录集合（`~/.manage-skills/cache/sources` 及其真实路径别名）；`can_write` 命中只读目录返回 false（`can_write_dir` 仍允许 clone/pull 建目录），从而 `authorize_write` / `authorize_remove` 拒绝覆盖或删除源缓存。

## F-05 桌面同步执行安全

- Rust 新增 `write_text_file_exclusive(path, content)`：`authorize_write` → 确保父目录 → `OpenOptions::create_new`；已存在返回 `false`；写入失败清理半成品；注册到 invoke handler。
- 桌面 `api/fs.ts` 新增 wrapper，demo backend 返回 `true`；`SyncFsDeps` 增加 `writeTextFileExclusive`、`realpath?`，`statPath` 带 `isFile` / `isSymbolicLink`。
- `executeSyncQueue` 开头 fail-closed 检查能力，使用 `manageSkillsDir/backups/.lock` 独占获取共享锁（与 CLI 相同路径），`try/finally` 释放。
- 每条执行前：
  - 归档：目标缺失 skipped；目标符号链接 failed；`targetHash` 不一致 skipped；路径根/源缓存检查；先备份再删除。
  - 同步：来源/目标路径位于各自根内且不在只读源缓存；目标符号链接 failed；来源 hash 与 `sourceHash` 不一致 skipped；目标 hash 与来源一致 skipped；`targetHash` 不一致 skipped；否则备份（manifest 记录 hash）并原子写入。
- 从 plan 队列得到的 `sourceRoot` / `targetRoot` 缺省时以路径所在技能目录兜底，兼容旧条目。

## 兼容性

- OpenSpec 新规格均为增量要求，既有计划/索引 schema 兼容：`excluded.stale`、`stalePruned` 为可选字段。
- 旧 `fromHash` / `toHash` 评测结果继续支持；旧备份目录与旧队列条目保持可读。
