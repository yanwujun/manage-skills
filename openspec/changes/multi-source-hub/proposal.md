# Proposal

## Why

现在工具只支持一个远程 hub，且只在执行 `diff`/`sync` 时顺带 `git pull`；用户无法把多个可信公共仓库当作只读来源持续拉取、人工审阅变更，再把决定保留的技能提升进自己的权威库。结果是「一次性拉取」而不是可持续的技能库。

## What Changes

- 在 `~/.manage-skills/config.json` 新增 `sources`：多个远程 git 仓库，按源独立缓存到 `~/.manage-skills/cache/sources/<source-id>/`，全部只读，不能成为 `sync plan` 的写入目标。
- 新增首次接入确认：加入源后先展示仓库 URL、发现的技能数、LICENSE 声明，用户确认后才进入索引。
- 桌面端打开时每 24 小时对到期源执行快进拉取，设置页另提供「立即拉取」；CLI 提供手动拉取命令。
- 上游新提交按技能标记 `unreviewed`：相对上次确认版本 hash 有变化的技能进入未审状态，`unreviewed` 技能 MUST NOT 进入任何发往 Agent 的同步计划。
- 新增按源 diff 审阅：展示上次确认 commit 到当前的技能目录变更（覆盖 `SKILL.md` 与附属文件），可勾选跳过个别技能，确认后写回 `reviewedCommit`。
- 在 `~/.manage-skills/config.json` 新增 `targetRepo`：一个远程权威仓库及其本地 clone。用户在相似组或技能详情中显式执行「提升到 hub」，工具把技能目录写入本地 clone 的 `kept/<skill-name>/`；同名来源冲突时追加 `--<source-id>` 后缀。工具 MUST NOT 自动 commit 或 push。
- 索引条目新增来源与未审标记，资源目录与技能卡片展示来源仓库和 `unreviewed` 状态。
- **BREAKING**：多个源按 URL 分目录缓存，旧单一 `cache/hub` 仅保留给 `diff --hub` 的既有用法；`config.json` 新增字段为可选，旧配置继续可用。

## Capabilities

### New Capabilities

- `source-pull`: 多源远程技能仓库的配置、缓存、首接确认、定时快进拉取、失败隔离与未审状态。
- `hub-promotion`: 把保留技能显式提升到目标权威仓库的本地 clone，包含目录布局、同名冲突处理与手动推送提示。

### Modified Capabilities

- `skill-inventory`: 索引纳入只读来源技能，记录来源仓库与 `unreviewed` 状态，扫描时合并源缓存。
- `hub-diff-report`: 识别目标仓库的 `kept/<name>/SKILL.md` 布局，使提升后的技能可被 `diff`/`sync` 读取。
- `sync-plan`: 同步计划排除只读来源与 `unreviewed` 技能，禁止向源缓存写入。
- `resource-catalog`: 列表展示来源仓库与未审标记，支持按来源筛选。
- `desktop-settings`: 新增源仓库列表、目标仓库配置、拉取状态与「立即拉取」入口。
- `desktop-shell`: 应用启动时检查并执行到期拉取；新增受控 git 命令，路径限定在 `~/.manage-skills/`。

## Impact

- `src/packages/core/src/core/hub.ts`：新增按源解析与独立缓存目录。
- `src/packages/core/src/core/scan.ts`、`index-store.ts`、`types/index.ts`：索引条目增加 `origin`、`unreviewed`、`sourceId`。
- `src/packages/core/src/core/sync.ts`：计划生成过滤只读来源与未审技能。
- `src/packages/core/src/storage/config-store.ts`：读写 `sources`、`targetRepo`。
- `src/apps/cli/src/commands/`：新增 `source` 命令组（add/list/pull/review），`diff`/`sync` 读取新配置。
- `src/apps/desktop/src/features/settings/`、`features/catalog/`、`features/similarity/`：源管理、审阅、提升入口。
- `src/apps/desktop/src-tauri/src/main.rs`：新增 `git_pull_source`、`copy_dir` 等受控命令。
- 数据目录：`~/.manage-skills/config.json`、`~/.manage-skills/sources-state.json`、`~/.manage-skills/cache/sources/<id>/`、`~/.manage-skills/target/<repo>/`。
- 不新增运行时依赖；git 访问继续使用用户本机已安装的 git。