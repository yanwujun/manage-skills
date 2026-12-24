# Tasks

## 1. 路径与文件系统基础

- [x] 1.1 `src/packages/core/src/utils/path.ts` 增加路径分段归一（解析 `.`/`..`）、归一化包含判断与技能名单段校验（拒绝空、`.`、`..`、`/`、`\`、`:`、控制字符）；更新 `isUnderPath` 使用归一化路径且保持原签名与大小写默认值；新增 `src/packages/core/test/path.test.ts` 覆盖 Unix/Windows 风格、`..` 越界、大小写与非法名称；运行 `npx vitest run src/packages/core/test/path.test.ts` 通过。
- [x] 1.2 `src/packages/core/src/utils/fs.ts` 增加可选 `writeTextFileExclusive?`；`src/apps/cli/src/io/node-fs.ts` 用 `open(..., 'wx')` 实现（EEXIST 返回 false，其他错误抛出）；`src/packages/core/test/helpers/memory-fs.ts` 实现同语义独占写；`src/apps/cli/test/node-fs.test.ts` 覆盖首次成功、二次返回 false 与内容可读；运行 `npx vitest run src/apps/cli/test/node-fs.test.ts` 通过。

## 2. 同步计划与 pull 修复

- [x] 2.1 `src/packages/core/src/storage/plan-store.ts` 将计划快照升为 schemaVersion 2 并保存/校验 sha256 完整性字段，`loadPlan` 对旧版本、缺完整性字段、内容被改动与结构非法均拒绝；`src/packages/core/test/sync-plan.test.ts` 覆盖合法保存读回、篡改、缺字段与旧版本；运行 `npx vitest run src/packages/core/test/sync-plan.test.ts` 通过。
- [x] 2.2 `src/packages/core/src/core/sync.ts` 实现 pull 布局目标（update 指向现有 hub skill 路径，create 按 `root`/`kept`/`skills` 布局拼接）、技能名安全校验并报告被排除的非法名称（`excluded.invalid`）、只读 hub 过滤仅作用于显式 `readOnlyHubs`；`src/packages/core/test/sync-plan.test.ts` 覆盖 pull 布局、用户自有 hub、只读 hub、非法名称；运行该测试通过。
- [x] 2.3 `src/apps/cli/src/commands/sync.ts` 的 `runSyncPlan` 仅在 hub 位于 `~/.agents/skills`、`~/.manage-skills/cache/sources`、`~/.manage-skills/cache/hub` 时传 `readOnlyHubs`；新增 `src/apps/cli/test/sync.test.ts` 覆盖用户 hub 的 pull 计划非空、只读 hub 仍被拒绝；运行 `npx vitest run src/apps/cli/test/sync.test.ts` 通过。
- [x] 2.4 `src/packages/core/test/sync-e2e.test.ts` 增加 `kept/` 与 `skills/` 布局的 pull 端到端用例（生成计划→执行→目标路径正确、hub 根无重复副本）；更新 `docs/sync.md` 的 pull 与计划快照说明；运行 `npx vitest run src/packages/core/test/sync-e2e.test.ts` 通过并核对文档命令可执行。

## 3. 提升路径安全

- [x] 3.1 `src/packages/core/src/core/promotion.ts` 对 frontmatter `name`/目录名做安全单段校验，并校验归一化目标位于 `targetRoot/kept` 下；`src/packages/core/test/promotion.test.ts` 覆盖 `../../x`、`a/b`、`C:evil` 与控制字符被拒绝且无越界写入；运行 `npx vitest run src/packages/core/test/promotion.test.ts` 通过。
- [x] 3.2 `src/apps/cli/src/commands/promote.ts` 在创建临时目录、复制、rename、写替换备份前校验目标位于 `targetRoot/kept`、备份位于 `backupRoot`，失败时清理本次临时目录；`src/apps/cli/test/promote.test.ts` 覆盖越界名称拒绝与仓库外无新文件；运行 `npx vitest run src/apps/cli/test/promote.test.ts` 通过。
- [x] 3.3 在 `docs/manual.md` 提升说明中补充非法技能名会被拒绝的边界，并与 CLI 实际报错核对一致。

## 4. 执行门禁与可靠性

- [x] 4.1 `src/packages/core/src/core/sync-executor.ts` 用 `lstat` 判符号链接、用 `realpath` 校验目标/最深已存在父目录真实路径在允许根内，缺少 `lstat`/`realpath` 时 fail-closed，并校验 `sourcePath` 位于 `allowedRoots ∪ {plan.hubRoot}`；`src/packages/core/test/sync-executor.test.ts` 覆盖 `..` 越界、目标符号链接、父目录符号链接逃逸、来源越界与合法路径；运行该测试通过。
- [x] 4.2 `src/packages/core/src/core/sync-executor.ts` 改为独占创建锁（缺失独占能力 fail-closed、失败不写任何目标、`finally` 只释放本次锁、内容含时间与 `lockOwner`）、每条备份后立即原子重写 manifest、`executeItem` 全流程 try/catch 记 failed 并继续；`src/apps/cli/src/commands/sync.ts` 的 `runSyncApply` 在 pull 方向把 `hubRoot` 加入 `allowedRoots`、只对只读 hub 传 `readOnlyHubs`、透传 `lockOwner`；`src/packages/core/test/sync-executor.test.ts` 与 `src/apps/cli/test/sync.test.ts` 覆盖并发拒绝、单条异常不中断、备份后 manifest 即时可读、pull apply 成功；运行两测试通过。
- [x] 4.3 更新 `docs/sync.md` 的 apply 与安全边界说明（原子锁、增量 manifest、符号链接/真实路径门禁、pull 可写 hub），确认与实现及测试一致。

## 5. 备份恢复校验

- [x] 5.1 `src/packages/core/src/core/sync-executor.ts` 的 `restoreBackup` 增加必填 `allowedRoots`，逐条校验备份路径位于 `backupDir` 真实路径内、原路径位于允许根真实路径内且非符号链接、备份字节 sha256 与 manifest `hash` 一致；不合法项记 failed 且不执行 pre-restore 备份或写入；`src/packages/core/test/sync-executor.test.ts` 覆盖越界路径、符号链接逃逸、hash 不一致与合法恢复；运行该测试通过。
- [x] 5.2 `src/apps/cli/src/commands/sync.ts` 的 `runSyncRestore` 从 `discoverInstances` 实例根与匹配的合法计划快照 `hubRoot` 推导 `allowedRoots`（不信任 manifest 自带根）；`src/packages/core/test/sync-e2e.test.ts` 与 `src/apps/cli/test/sync.test.ts` 覆盖合法恢复、计划缺失时 hub 目标拒绝且实例目标仍可恢复；运行两测试通过。
- [x] 5.3 更新 `docs/sync.md` 的 restore 说明（授权根、清单与 hash 校验、失败条目行为）；核对文档描述与 CLI 报错一致。

## 6. 集成验证

- [x] 6.1 运行 `npm run typecheck` 与 `npx vitest run` 全量通过（记录用例数与失败项为 0）。
- [x] 6.2 运行 `npx eslint` 覆盖本次改动文件通过。
- [x] 6.3 运行 `openspec validate egm-immediate-remediation --strict` 通过，并复核 `docs/sync.md`、`proposal.md`、`design.md`、`tasks.md` 无与实现冲突的描述。

## Workflow follow-up

- 实现完成并验证后，按 OpenSpec 归档流程将 delta specs 合并回 `openspec/specs/` 并检查主规格验证通过。
