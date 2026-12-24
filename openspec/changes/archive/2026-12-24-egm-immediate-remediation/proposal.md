# Proposal

## Why

EGM 评审核实了 2 个 P0 与 5 个需立即止损的 P1：CLI pull 方向因只读 hub 过滤恒为空且目标路径忽略 hub 布局；提升与同步路径可被 `..` 穿越；恢复流程信任备份清单路径；计划快照缺少完整性校验；符号链接守卫因 `stat` 跟随链接而永不触发；执行锁非原子、manifest 仅在末尾落盘且单条异常会中断整批。它们直接破坏同步可用性或写入安全边界，需先于其余整改项修复。

## What Changes

- 修复 CLI pull 计划与执行：用户可写 hub 不再被当作只读目标拦截；pull 的 update/create 目标按 hub 实际布局（根 / `kept/` / `skills/`）生成。
- 技能名与路径安全收口：提升与同步仅接受单段安全名，拒绝 `..` 与路径分隔符；所有写入目标基于归一化路径与真实路径做包含校验，并覆盖父目录符号链接逃逸。
- 恢复校验：`restore` 仅允许清单中 backupPath / originalPath 位于合法根目录内的条目，且校验备份文件 hash；不合法条目拒绝写入并在结果中报告。
- 计划快照增加内容完整性校验，加载时校验失败拒绝执行。
- 同步执行加固：用 `lstat` 判定符号链接；执行锁改为独占创建；每完成一条备份即增量写入 manifest；单条执行异常不再中断其余条目。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `sync-plan`: pull 方向可写 hub 与布局目标、技能名安全校验、计划快照完整性校验。
- `sync-execution`: 原子执行锁、增量 manifest、逐条异常隔离、符号链接与真实路径门禁、备份恢复清单校验。
- `hub-promotion`: 提升技能名安全校验与仅写入目标仓库 `kept/` 的路径包含约束。

## Impact

- 核心包修改：`src/packages/core/src/utils/path.ts`、`src/packages/core/src/utils/fs.ts`、`src/packages/core/src/core/sync.ts`、`src/packages/core/src/core/sync-executor.ts`、`src/packages/core/src/core/promotion.ts`、`src/packages/core/src/storage/plan-store.ts`。
- CLI 修改：`src/apps/cli/src/commands/sync.ts`、`src/apps/cli/src/commands/promote.ts`、`src/apps/cli/src/io/node-fs.ts`。
- 测试修改/新增：core 的 sync-plan / sync-executor / promotion / sync-e2e / helper `memory-fs`，CLI 的 node-fs / promote；新增 core `path.test.ts` 与 CLI `sync.test.ts`。
- 文档对齐：`docs/sync.md`、`openspec/specs/sync-plan/spec.md`、`openspec/specs/sync-execution/spec.md`、`openspec/specs/hub-promotion/spec.md`。
- 不新增运行依赖；不改桌面端（desktop 的同步/备份/历史缺口另批处理）；不改其余 P1/P2 条目。
