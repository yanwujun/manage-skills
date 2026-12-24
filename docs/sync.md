# 同步（计划 → 执行 → 恢复）

同步把 hub（权威库）与各 agent 实例的技能对齐。所有写操作都遵循同一条路径：**先生成计划、再确认、再执行、失败可恢复**。计划阶段不写任何技能文件。

> 路径约定：`<home>` 表示用户主目录（POSIX 为 `$HOME`，Windows 为 `%USERPROFILE%`）；`<manage-dir>` 表示 `<home>/.manage-skills`（POSIX 下即 `$HOME/.manage-skills`，Windows 下即 `%USERPROFILE%\.manage-skills`）；`<hub-dir>` 表示本地 hub 目录，`<url>` 表示远程 hub 的 git 地址。示例中的路径均为占位符，请按所用平台替换。

## 流程

```bash
# 1. 先刷新索引
npx manage-skills scan

# 2. 生成计划（冲突需选边）
npx manage-skills sync plan --hub <hub-dir> --select pdf-toolkit=hub

# 3. 查看预演输出，确认后执行
npx manage-skills sync apply --plan plan-mwvtc4ed

# 4. 需要时从备份恢复
npx manage-skills sync restore --backup <manage-dir>/backups/2026-11-25_15-39-55
```

## sync plan

```bash
# 默认 push：以 hub 为准更新各 agent；hub 独有技能需要 --target 才会生成条目
npx manage-skills sync plan --hub <hub-dir> --target cursor

# 回收：把 agent 里独有的技能收进 hub
npx manage-skills sync plan --hub <hub-dir> --direction pull

# 冲突选边（可多次），未选边的冲突只进入计划、不会执行
npx manage-skills sync plan --hub <hub-dir> --select alpha=hub --select beta=skip

# JSON 输出（含 planPath）
npx manage-skills sync plan --hub <hub-dir> --json

# 远程 hub 直接传 git 地址（与 diff 使用同一解析逻辑，按地址隔离缓存）
npx manage-skills sync plan --hub <url> --target cursor
```

pull 的落点规则：

- 更新已有技能：写回 hub 中该技能现有路径（`hubSkill.path`），不会改布局；
- 回收新技能：按 hub 现有布局拼接目标：`root` 布局为 `<hub>/<技能名>/SKILL.md`，`skills/` 与 `kept/` 布局分别为 `<hub>/<layout>/<技能名>/SKILL.md`；
- 只读 hub 仅限共享/缓存目录（`<home>/.agents/skills`、`<manage-dir>/cache/sources`、`<manage-dir>/cache/hub` 及其按 URL 派生的子目录），用户自有 hub 可正常 pull 写入；远程 hub 缓存始终只读；
- 非法技能名（空、`.`、`..`、含 `/`、`\`、`:`、控制字符或首尾空白）会被排除并在预演中提示 `[排除] … 非法名称技能 N 个`；
- hub 中 `SKILL.md` 非有效 UTF-8 的技能会被扫描标为无效并从计划排除，预演提示 `[排除] … 编码无效技能 N 个`；
- 已失效（stale）、来源仓库缓存（`origin: source`）与未审阅（`unreviewed`）的记录不参与同步，预演提示 `[排除] … 已失效技能 N 个`；已失效记录不占用同名路径，仍允许重新创建。

输出示例：

```text
计划 plan-mwvtc4ed 已保存：<manage-dir>/plans/plan-mwvtc4ed.json
创建 0 · 更新 1 · 冲突 0 · 跳过 0
PUSH update alpha -> <home>/.claude/skills/alpha/SKILL.md（copy）
```

## sync apply

```bash
npx manage-skills sync apply --plan plan-mwvtc4ed
# 或直接指定快照路径
npx manage-skills sync apply --plan <manage-dir>/plans/plan-mwvtc4ed.json
```

执行前会：

1. 校验来源与目标文件 hash 与计划快照一致，不一致的条目跳过；计划条目必须显式包含 `targetHash`（创建类为 `null`，目标已存在时为合法哈希），字段缺失的计划直接拒绝执行；
2. 对来源、目标路径做词法归一与真实路径校验：目标与来源必须位于授权目录内（CLI 为各 agent 实例根；pull 方向额外包含计划中的 `hubRoot`），目标不得位于只读 hub 之下、不得是符号链接；缺少 `lstat` / `realpath` 能力时直接拒绝执行；
3. 通过独占创建 `<manage-dir>/backups/.lock` 获取执行锁（内容包含获取时间 `acquiredAt` 与持有者 `owner`，CLI 传入 `cli:<pid>`，桌面端共用同一把锁），锁已存在时不写任何目标；结束或异常时在 `finally` 中释放本次锁；
4. 把将被覆盖的文件按**原始字节**备份到 `<manage-dir>/backups/<时间戳>/`（默认秒级时间戳；同一秒内目录已存在时依次追加 `-2`、`-3` 等后缀），`manifest.json` 的每条备份记录包含原始字节的 sha256，每写入一条备份条目立即原子重写 `manifest.json`，避免中途失败导致清单与备份不一致；来源文件不是有效 UTF-8 时该条记为 `failed`，不写入乱码；
5. 逐条按原始字节原子写入，单条失败（含读取/编码/写入异常）只记该条 `failed`，不影响其余条目。

桌面端同步执行与 CLI 遵循同一套安全边界：执行前复核来源/目标 hash 与计划一致，发现被外部修改则跳过该条；拒绝符号链接、越界路径与只读源缓存；与 CLI 共用 `<manage-dir>/backups/.lock` 执行锁。

结果输出 created / updated / skipped / failed 及失败原因。

## sync restore

```bash
# 全量恢复
npx manage-skills sync restore --backup <manage-dir>/backups/2026-11-25_15-39-55

# 只恢复某个技能
npx manage-skills sync restore --backup <manage-dir>/backups/2026-11-25_15-39-55 --skill alpha
```

恢复前的授权与校验：

- 授权根目录由 CLI 推导：`discoverInstances` 得到的各 agent 实例根，加上 `manifest.planId` 对应且校验通过的计划快照中的 `hubRoot`；不信任 manifest 自带的任何根目录字段；
- 逐条校验 `backupPath` 位于备份目录真实路径内且为常规文件，`originalPath` 位于授权根真实路径内且不是符号链接，备份文件字节的 sha256 必须等于 `entry.hash`；
- 任一项不通过只把该条记为 `failed` 并输出原因，不执行该条的 pre-restore 备份，也不写入目标；其余合法条目继续恢复；
- 备份与恢复都按原始字节读写，非 UTF-8 文件（如 GBK 编码）恢复后字节与原文一致；文件系统缺少字节级原子写能力时同步与恢复直接拒绝执行；
- 恢复前会把当前状态二次备份到 `<备份目录>/pre-restore/<时间戳>/`，避免「恢复本身造成丢失」；有失败条目时 CLI 退出码为 2。

## 安全边界

| 规则 | 行为 |
| --- | --- |
| 只读 hub | 共享/缓存 hub 下的目标拒绝写入；用户自有 hub 允许 pull 写入；`diff`/`plan` 对 hub 只读 |
| 路径门禁 | 目标、来源、恢复路径均做归一化 + 真实路径校验，拒绝 `..`、符号链接与授权根外路径；缺少 `lstat`/`realpath` 时 fail-closed |
| 计划快照 | schemaVersion 2 + sha256 校验；旧版本、缺校验字段、结构非法或缺少 `targetHash` 一律拒绝加载 |
| 显式删除 | 常规同步只创建/更新，不删除技能文件；旧备份目录清理使用 `backup prune`（见下节），它不会删除技能 |
| 不静默降级 | 选择 symlink 但环境不支持时直接报错，不改成 copy |
| 不覆盖计划外改动 | 执行前 hash 复核，目标被外部修改则跳过该条 |
| 并发保护 | 独占创建 `.lock`（含获取时间与持有者）；异常退出后可手动删除后重试 |
| 恢复校验 | 只恢复授权根内且清单 hash 一致的条目；非法条目失败且不写入 |
| 编码保真 | 备份、写入、恢复均按原始字节处理；来源非 UTF-8 显式失败，非法 UTF-8 hub 技能不进入计划 |

## backup prune

清理同步备份目录，只保留最近 N 份（默认 50）；不会删除任何技能文件：

```bash
# 先预览将清理的备份目录
npx manage-skills backup prune --dry-run

# 实际清理，保留最近 50 份
npx manage-skills backup prune --keep 50
```

## 范围限制

- 可同步：SKILL.md 技能与指令文件
- 不可同步：MCP、Hooks、记忆、子代理（记忆/MCP/Hooks 的写入会破坏 agent 启动）

## 计划快照格式

快照位于 `<manage-dir>/plans/<id>.json`，结构由 `src/packages/core/schema/sync-plan.schema.json` 定义，CLI 与桌面端共用同一 schema。字段变更会同时打破两端的契约测试。

落盘格式为 `{ "schemaVersion": 2, "plan": <SyncPlan>, "checksum": "<sha256>" }`，`checksum` 是对 `plan` 做键排序规范化后的 JSON 计算的 sha256。加载时校验版本、结构、校验字段与内容完整性；任一不符都会拒绝加载并返回错误，不会把损坏或被篡改的计划用于执行。
