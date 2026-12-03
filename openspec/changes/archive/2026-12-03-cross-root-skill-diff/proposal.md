# Proposal

## Why

同一技能被复制到多个 Agent 根目录（如 `~/.cursor/skills` 与 `~/.claude/skills`）是常见且合理的使用方式，但当前只要同名且内容不同就进入「同名冲突」并要求选边，把正常差异当成错误。同时缺少按 Agent 对照清单的能力，用户无法快速回答「Cursor 比 Claude 多哪些技能」；现有差异展示是单栏 unified 文本，难以定位两侧对应行。

## What Changes

- **允许跨根重复**：跨 Agent 同名但内容不同的技能保留全部，审计中标为信息级「跨根差异」，不要求选边、不阻塞同步；同一 Agent 内同名技能仍按冲突处理（按 `agent + 技能名` 聚合）。
- 现有「同名冲突」入口改名为「技能对比」，内部两个 Tab：**跨根清单**与**加载冲突**。
- 跨根清单按 **Agent** 聚合（cursor / claude / codex / hermes），选择左右两个 Agent 后展示仅左侧、仅右侧、两侧共有三组清单；共有项区分内容相同与内容不同，并显示计数与涉及实例。
- 「仅左侧」或「仅右侧」的技能支持打开单栏只读全文；「内容相同」的共有项不提供打开入口。
- 内容不同的共有项打开**双栏文件对比**：左右完整 `SKILL.md`、行号对齐、差异高亮，默认同步滚动并提供同步开关。
- CLI `buildSyncPlan` 口径保持不变（显式同步时仍按同名冲突处理），在文档中注明与 `audit` 的差异。
- 明确不做：从对比页写入/覆盖、自动合并、三方对比、跨机器对比、Markdown 渲染预览。

## Capabilities

### New Capabilities

- `cross-root-diff`: 按两个 Agent 对照技能清单（仅左/仅右/共有），并对同名不同内容的技能提供左右双栏逐行文件对比。

### Modified Capabilities

- `skill-audit`: 跨 Agent 同名不同内容从「drift 告警」调整为「跨根差异」信息，不再计入可同步项。
- `conflict-resolution`: 冲突分组收敛为同一 Agent 内同名技能；差异展示改为双栏全文对比，入口并入「技能对比」的加载冲突 Tab。

## Impact

- `src/packages/core/src/core/audit.ts`：drift 判定与严重级别、可同步计数。
- `src/packages/core/src/utils/text-diff.ts`：新增左右行对齐的 side-by-side diff 结果。
- 新增 `src/packages/core/src/core/compare.ts`：按 Agent 的跨根清单对照纯函数。
- `src/apps/desktop/src/features/conflicts/`：冲突分组改为 `agent + 技能名`，并作为「技能对比」Tab 之一。
- 新增 `src/apps/desktop/src/features/compare/`：Agent 选择、清单对照、单栏查看与双栏文件对比组件。
- `src/apps/desktop/src/App.tsx`、`store.ts`：导航与视图标识调整（「同名冲突」→「技能对比」）。
- `src/apps/desktop/test/`、`src/packages/core/test/`：对比、side-by-side diff 与冲突分组单测。
- 文档：`docs/audit.md`、`docs/desktop.md` 更新判定口径、对比视图与 CLI 差异说明。