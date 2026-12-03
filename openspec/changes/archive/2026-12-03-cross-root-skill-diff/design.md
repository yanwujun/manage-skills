# Design

## Context

见 proposal.md。当前实现的关键事实：

- `audit.ts` 的 `detectDrift` 按技能名聚合，跨 agent/实例同名不同 hash 即产出 `drift`（warning），并计入可同步项。
- 桌面「同名冲突」视图 `buildConflicts` 按名称聚合全部技能，内容 hash 不同即成组并要求选边；`buildSyncQueue` 依赖该分组生成 update 条目。
- 差异展示 `diffText` 是按行号逐位比较，输出单栏 `+/-` 文本，没有行对齐与双栏结构。
- `SkillRecord` 有 `agent` 与 `instanceId`；同一 Agent 可能有 Windows / WSL 等多个实例。
- `readTextFile` 对已扫描路径可读；上一变更 `skill-catalog-ux` 已提供详情抽屉与分页作为复用基础。

## Goals / Non-Goals

**Goals:**

- 跨 Agent 同名不同内容成为合法状态，不再进入冲突/选边流程。
- 提供按 Agent 的清单对照、单侧只读查看与双栏文件对比。
- 冲突视图只处理同一 Agent 内同名冲突，并并入「技能对比」的加载冲突 Tab。

**Non-Goals:**

- 对比页写入/覆盖、自动合并、三方对比、跨机器实例。
- 修改 CLI `buildSyncPlan` 的冲突口径（本轮只改 audit 展示与文档）。

## Decisions

### 决策 1：按 Agent 聚合的跨根对照

新增 `src/packages/core/src/core/compare.ts`：

```ts
export interface RootCompareSide {
  agent: AgentId;
  records: SkillRecord[];
}
export interface RootCompareResult {
  onlyLeft: SkillRecord[];
  onlyRight: SkillRecord[];
  common: Array<{
    name: string;
    left: SkillRecord[];
    right: SkillRecord[];
    sameContent: boolean;
    instances: string[]; // 涉及实例，供界面展示
  }>;
}
export function compareAgents(
  records: SkillRecord[],
  leftAgent: AgentId,
  rightAgent: AgentId,
): RootCompareResult
```

- 输入先过滤 `origin === 'source'` 与 `stale` 记录，只比较本机 Agent 技能。
- 匹配键 = `frontmatter.name ?? relativePath`；同一 Agent 内同名多实例/多路径时保留数组。
- `sameContent` 要求两侧所有记录 hash 集合完全一致；仅一侧存在时进入 onlyLeft / onlyRight。
- 纯函数、无 IO，单测覆盖。

### 决策 2：双栏 diff 采用 LCS 行对齐

在 `text-diff.ts` 新增 `diffSideBySide(before, after)`，返回：

```ts
interface SideBySideRow {
  left?: { lineNo: number; text: string };
  right?: { lineNo: number; text: string };
  kind: 'same' | 'added' | 'removed' | 'changed';
}
```

先用 LCS 找出两侧相同行作为锚点；未匹配区间内左右都有内容时配对为 `changed`，仅左为 `removed`，仅右为 `added`。行数超过 2000 行时退化为按行号比较，避免 O(n²) 占用。保留现有 `diffText` 不动。

### 决策 3：导航合并为「技能对比」

- 复用现有 `conflicts` 视图键，导航文案改为「技能对比」，渲染新的 `SkillCompareView`，内部两个 Tab：
  - **跨根清单**：`CrossRootCompareView`。
  - **加载冲突**：现有 `ConflictView`（改为双栏展示）。
- 不再新增独立导航项，避免「同名冲突」长期空页。
- 跨根清单左右选择为 Agent（去重后的 `agent` 列表，显示中文/英文名与实例数）；默认选中技能数最多的两个 Agent，选择结果存入 UI store，切换 Tab 后保留。
- 清单行显示技能名、涉及实例与路径；「内容不同」行提供「对比」按钮；「仅左侧/仅右侧」行点击打开单栏详情；「内容相同」行不可点。
- 单侧详情复用 `skill-catalog-ux` 的 `SkillDetailDrawer`，并加来源侧标签。

### 决策 4：双栏组件与同步滚动

新增 `features/compare/SideBySideDiff.tsx`：

- 左右两栏各一个滚动容器，sticky 栏头显示路径、mtime、hash 前 12 位。
- 行号与差异背景色；同步开关默认开启，开启时任一栏滚动同步另一栏（按滚动比例），关闭后独立滚动。
- 读取失败时对应栏显示 `Alert`，另一栏仍展示。

### 决策 5：冲突视图收敛

- `buildConflicts` 改为按 `agent + 技能名` 聚合，名称相同且 hash 不同才成组；跨 Agent 同名不再出现。
- 冲突组展示完整路径，保留「保留此版本 / 标记跳过 / 撤销」选边；`buildSyncQueue` 逻辑不变（仍按冲突组生成 update）。
- `ConflictView` 用 `SideBySideDiff` 替换单栏 `pre` 与「展开差异」按钮；作为「技能对比 → 加载冲突」Tab 渲染。

### 决策 6：审计口径调整，CLI 不变

- `detectDrift` 产出的 finding 改为 `severity: 'info'`，标题「跨根差异：技能名」，不计入可同步项。
- `src/packages/core/src/core/sync.ts` 的 `buildSyncPlan` 保持不变：显式同步时同名不同 hash 仍标 `conflict`。
- `docs/audit.md` 写明「audit 信息级 / sync plan 冲突」的口径差异与原因。

## Risks / Trade-offs

- [LCS 性能] → 2000 行上限，超出退化为逐行比较。
- [Agent 聚合掩盖实例差异] → 清单行必须显示涉及实例与路径，避免用户把 Windows/WSL 两份当成一份。
- [同 Agent 同名冲突误伤] → 同名但不同目录的有意副本会被要求选边并可能被覆盖；冲突组显示完整路径并保留「跳过」，文档写明选边即覆盖。
- [审计与 CLI 口径分裂] → 文档显式说明，不静默统一，避免无确认覆盖。
- [同步滚动行数差异大] → 提供同步开关，关闭后独立滚动。

## Migration Plan

无数据迁移；升级后重新扫描即按新口径展示。