# Design

## Context

EGM 评审确认的问题集中在 core/CLI 的同步与提升链路（见 `proposal.md`）。当前实现有三类约束：

- core 通过 `FileSystemReader` / `FileSystem` 抽象文件系统，已可选提供 `lstat`、`realpath`，CLI 的 `NodeFs` 已实现二者，但 `sync-executor` 仍使用跟随符号链接的 `stat`。
- `path.ts` 只做词法拼接与 `isUnderPath` 前缀判断，不解析 `.` / `..`，无法独立保证路径不越界。
- 计划、备份清单（manifest）都是普通 JSON 文件；恢复与执行直接信任其中路径。桌面端使用独立实现，不经过 CLI 的 `sync-executor`，不在本次范围。

## Goals / Non-Goals

**Goals:**

- pull 方向在用户自有 hub 上可用，并写入 hub 当前布局的正确位置。
- 提升、同步、恢复三条写入链路都在「名称合法 + 归一化路径 + 真实路径」三层校验后执行。
- 执行锁原子获取；备份与 manifest 同步增量落盘；单条异常不中断整批。

**Non-Goals:**

- 不改变桌面端同步/备份/历史实现，不修复 desktop 绕过只读/未审门禁、无历史记录等问题。
- 不处理非 UTF-8 字节保真（F-15）、Windows `.cmd` 执行（F-17）、备份裁剪（F-09）等其他 P1/P2。
- 不引入本地密钥、签名服务或新的运行依赖；不改 `scan`、`diff` 的只读行为。
- 不自动清理 stale lock 或自动修复损坏计划；失败时要求用户明确处理。

## Decisions

### D1 pull 只读判定放在 CLI 调用方，core 保留显式 `readOnlyHubs`

- core 的 `buildSyncPlan` / `executeSyncPlan` 继续按显式传入的 `readOnlyHubs` 拒绝写入；CLI 只在 hub 属于只读目录（`~/.agents/skills`、`~/.manage-skills/cache/sources/`、`~/.manage-skills/cache/hub/`）时把这些目录作为 `readOnlyHubs` 传入，用户自有 hub 返回空数组。
- pull 执行时 `allowedRoots` = 已发现 agent 实例根 + `plan.hubRoot`；push 仍只用实例根。
- 备选：让 core 在 pull 方向忽略 `readOnlyHubs` —— 否决，会破坏库层对只读 hub 的保护契约，且未来其他调用方仍可能误传。

### D2 pull 目标路径由 hub 布局决定

- `buildSyncPlan` 已通过 `scanHub` 拿到 `layout`（`root` / `skills` / `kept`）：
  - pull update 的目标直接使用 hub 中该技能现有的 `hubSkill.path`，避免在 hub 根生成重复副本；
  - pull create 按布局拼接 `<hubRoot>/<name>/SKILL.md`、`<hubRoot>/kept/<name>/SKILL.md` 或 `<hubRoot>/skills/<name>/SKILL.md`。
- 备选：给 `HubSkill.relativePath` 加布局前缀并让所有调用方适配 —— 否决，`relativePath` 语义是相对扫描根，改动影响 hub diff 等只读功能；在计划生成处按布局拼目标更局部。

### D3 统一路径 helper 与双层门禁

- 在 `utils/path.ts` 增加纯词法分段归一（处理 `.` / `..`，保留 Unix 根与 Windows 盘符/UNC 根）与归一化包含判断（`isUnderPath` / `isSamePath`，按传入大小写策略比较）；`isUnderPath` 改为基于归一化后的路径比较，保留原有参数与默认大小写语义。
- 新增技能名校验 helper：拒绝空、`.`、`..`、含 `/`、`\`、`:` 或控制字符（U+0000–U+001F、U+007F）。sync 计划、提升、CLI 提升均在拼接路径前调用。
- 执行门禁分两层：
  1. 词法层：目标归一化后必须位于允许根内且不在只读 hub 内；
  2. 真实路径层：用 `lstat` 检测目标本身是否为符号链接；用 `realpath` 解析目标（不存在时解析最深的已存在祖先再拼回剩余段），确认真实路径仍在允许根的真实路径内，拦截父目录符号链接逃逸。
- `sync-executor` 对 `lstat`、`realpath` 采用 fail-closed：文件系统实现缺少任一能力时拒绝执行并报错，不静默退回旧 `stat` 或纯词法判断。`NodeFs`、测试用 `memory-fs` 均已具备两者。
- 备选：依赖 `path.resolve` 或仅做词法检查 —— 否决，无法防父目录符号链接；引入平台原生 `openat`/`O_NOFOLLOW` —— 否决，跨 Windows/Linux 且 core 保持平台无关。

### D4 计划快照版本升级与内容完整性校验

- `plan-store.ts` 将 `PLAN_SCHEMA_VERSION` 升为 2，快照保存 `{ schemaVersion, plan, checksum }`，`checksum` 为对规范化 JSON（对象键排序）的 `plan` 计算 sha256。
- `loadPlan` 必须校验 schema 版本、结构、checksum 三者全部通过才返回计划；旧版本、缺 checksum、内容被改动的快照视为无效并返回错误，`sync apply` 不执行任何条目。
- 这是篡改检测而非身份认证：能修改文件并重新计算 hash 的本地攻击者仍需被 D3 路径门禁与允许根拦住。备选：使用本地密钥算 HMAC —— 需要密钥存储/轮换设计，超出本次止损范围，作为后续可选加固。

### D5 恢复校验：授权根由调用方提供，清单路径与 hash 全部核验

- `restoreBackup` 的 `RestoreOptions` 增加必填 `allowedRoots`；逐条校验：
  - `backupPath` 归一化并解析真实路径后位于 `backupDir` 内（拒绝符号链接逃出备份目录）；
  - `originalPath` 归一化并解析父目录真实路径后位于某个 `allowedRoots` 内，且目标本身不是符号链接；
  - 读取备份文件字节计算 sha256，必须等于 manifest 的 `hash`；
  - 任一项失败仅将该条记为 failed 并给出原因，不执行 pre-restore 备份、不写原路径。
- CLI `runSyncRestore` 从环境重新推导授权根：`discoverInstances` 的实例根；若 manifest 的 `planId` 对应计划快照存在且通过 D4 校验，再并入 `plan.hubRoot`。不信任 manifest 自带的任何根字段。
- 备选：把 `allowedRoots` 写进 manifest 后读取 —— 否决，manifest 本身不可信；恢复时让用户交互确认路径 —— 否决，CLI 非交互且不解决脚本场景。

### D6 提升路径与写入范围

- `promotion.ts` 用统一 helper 校验 `skillName`，并在返回目标路径前做归一化包含校验；非法名称直接抛错，不创建临时目录、不写台账。
- CLI `createNodePromotionHost` 在创建 `tempDir`、复制、`rename`、写替换备份前校验目标位于 `targetRoot/kept/` 内、备份位于 `backupRoot` 内；失败时清理本次临时目录。
- 备选：对非法名称做字符替换/清洗 —— 否决，导致技能名与台账、目录名不一致，还可能把不同技能静默合并；在 frontmatter 解析层全局拒绝 —— 否决，会让只读扫描/审计无法展示存量问题技能，校验应放在写入路径。

### D7 原子锁、增量 manifest 与异常隔离

- `FileSystem` 增加可选 `writeTextFileExclusive?(path, content): Promise<boolean>`；`NodeFs` 用 `fsp.open(path, 'wx')` 实现，`EEXIST` 返回 false，其他错误抛出；`memory-fs` 同步实现。执行器缺少该能力时同样 fail-closed。
- `executeSyncPlan` 先 `mkdirp(backupRoot)` 再独占创建 `.lock`；返回 false 时抛错且不写任何目标；锁内容记录获取时间与可选 `lockOwner`（CLI 传 PID 标识）；`finally` 仅释放本次创建的锁。
- `executeItem` 整个函数体（`lstat`/`stat`、来源读取、解码、hash 计算、备份、写入）包入 try/catch，异常转为 failed 结果；`executeSyncPlan` 对单条结果不再向外抛出。
- 每次覆盖前备份写入磁盘后，立即把 `BackupEntry` 加入内存数组并原子重写 `manifest.json`（含 `planId`、`createdAt`、当前全部 entries），再进入目标写入；新建文件不产生备份也不写空 manifest。manifest 整文件原子重写而非追加日志，规模为单次同步条目数，逻辑简单且无半截 JSON 风险。
- 备选：用 `mkdir` 做排他锁 —— 需要给 FS 抽象新增目录独占语义且测试替换成本更高；manifest 先写预期清单 —— 崩溃后会出现「记录存在但备份不存在」的假恢复条目；append-only JSONL + 最终合并 —— 增加文件格式与解析分支，本次不需要。

### D8 执行前来源路径约束

- `executeSyncPlan` 校验每个条目的 `sourcePath` 位于 `allowedRoots ∪ {plan.hubRoot}` 内（同样做归一化与真实路径校验），拒绝类型不正确、缺失或指向范围外的来源；随后仍执行既有来源/目标 hash 复核。
- 备选：只约束目标不约束来源 —— 否决，篡改计划仍可读取任意已知 hash 的文件作为来源。

## Risks / Trade-offs

- [Windows 路径大小写与 junction/符号链接] → 归一化与真实路径比较在 Windows 风格路径上使用大小写不敏感比较；补真实 `NodeFs` 临时目录测试覆盖 `lstat`、`realpath` 与独占创建。
- [旧计划快照失效] → schemaVersion 升到 2 后旧快照被拒绝；文档说明需重新 `sync plan`；测试覆盖旧版本与缺 checksum 报错。
- [恢复依赖计划快照判断 hub 目标] → 若用户删除了计划快照，hub 目标的恢复会因无法确认授权根而失败；错误信息明确提示；实例内目标不受影响。
- [非 UTF-8 备份 hash 不一致] → 本轮仍按 UTF-8 文本写备份（F-15 修复范围），此类旧备份恢复校验会失败并拒绝写入，避免写坏原文件；F-15 修复后改为字节级备份与校验。
- [`isUnderPath` 归一化行为变化影响其他调用方] → 保持函数签名与默认大小写参数不变，补充 `..`/`.` 单测并运行全量测试确认安全过滤不回归。
- [执行器 fail-closed 对第三方/测试 FS 实现不兼容] → 项目内 `NodeFs`、`memory-fs` 已实现 `lstat`/`realpath`，只需补独占写；错误信息明确列出缺少的能力。

## Migration Plan

1. 合并后无需数据迁移；旧计划快照需重新生成，旧备份可继续由 CLI 恢复（实例内目标直接通过，hub 目标需保留对应计划快照）。
2. 回滚：回退本次提交即可；新生成 v2 快照需用旧版本工具重新生成计划，新 manifest 字段与旧版兼容（含 `hash`）。
3. 文档同步更新 `docs/sync.md` 与三份 capability 主规格（归档时合并 delta）。
