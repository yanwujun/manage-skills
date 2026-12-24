# 审计检测

审计基于最近一次 `scan` 生成的索引，只读检测，不修改任何技能文件；已失效（stale）记录不参与审计。

## 六类检测

| 类别 | 含义 | 判定方式 | 级别 |
| --- | --- | --- | --- |
| `drift` | 跨根差异 | 技能名相同、内容 hash 不同（跨 agent / 跨实例）；跨根重复属正常情况，不要求选边 | 信息 |
| `dup` | 不同名但内容相同 | 内容 hash 相同、名称不同 | 信息 |
| `invalid` | 无法解析或超出限制 | 文件损坏、编码错误、frontmatter 缺失、YAML 损坏、Hermes description > 60 字符 | 错误 |
| `name-path-conflict` | 同 agent 内重名重路径 | 同一 agent 下相对路径与名称都相同，可能有一份无法加载 | 错误 |
| `version-drift` | 内容变了但版本没升 | 与版本历史最近一条相比 hash 变化、frontmatter version 未变（仅针对曾声明过 version 的技能） | 警告 |
| `unversioned` | 内容已变化但从未声明版本 | 技能从未在 frontmatter 声明过 version，内容相对首次扫描发生变化 | 信息 |

### 无效技能（`invalid`）的细分原因

扫描失败时会记录 `errorKind`，审计据此给出针对性建议：

| `errorKind` | 含义 | 建议处置 |
| --- | --- | --- |
| `nul` | 文件内容为 NUL 填充（全 `\0`） | 文件已损坏，从备份恢复或重新创建 |
| `empty` | 文件内容为空 | 补回内容，或确认后删除 |
| `encoding` | 文件不是有效 UTF-8 | 用 UTF-8 重新保存（Windows 下勿用 GBK） |
| `yaml` | frontmatter YAML 解析失败 | 修正缩进、引号、重复键 |
| `frontmatter-missing` | 缺少 YAML frontmatter | 补写 frontmatter（至少 name、description） |
| `read-failed` | 读取失败（权限、文件被占用等） | 检查文件权限与占用情况 |
| `symlink-broken` | 符号链接指向的目标不存在 | 修复或删除失效链接 |

> 旧索引里没有 `errorKind` 的条目，审计按「frontmatter 缺失 / YAML 损坏」给出通用建议；重新扫描后即补齐。

## 忽略项（抑制表）

审计结果可以「忽略」，忽略记录与生成报告分离保存，不写入被审计的技能文件：

- 文件：`~/.manage-skills/audit-suppressions.json`
- 键：`类别:路径#hash|路径#hash`（多侧路径按字典序排序），即**同一类别 + 每一侧的内容 hash**
- 失效规则：只要任意一侧内容 hash 变化，键就不再匹配，该条审计重新出现；同类同路径但内容已换不会被误忽略
- 生效范围：CLI `audit` 与桌面端共用同一份抑制表，被忽略的条目**不计入报告和分类计数**

桌面端可在审计面板逐条「忽略」，在「设置 → 已忽略的审计项」撤销。抑制文件损坏时读取报错，桌面端进入只读提示，避免覆盖原文件。

```json
{
  "entries": [
    {
      "key": "version-drift:~/.claude/skills/foo/SKILL.md#a1b2c3|~/.cursor/skills/foo/SKILL.md#a1b2c3",
      "kind": "version-drift",
      "sides": [
        { "path": "~/.claude/skills/foo/SKILL.md", "hash": "a1b2c3" },
        { "path": "~/.cursor/skills/foo/SKILL.md", "hash": "a1b2c3" }
      ],
      "createdAt": "2026-12-09T10:00:00.000Z"
    }
  ]
}
```

## 执行审计

```bash
# 先确保索引是最新的
npx manage-skills scan

# 文本报告（默认脱敏）
npx manage-skills audit

# JSON 报告（供脚本消费）
npx manage-skills audit --json

# 附带差异内容（会输出技能片段，谨慎使用）
npx manage-skills audit --full
```

## 脱敏规则

- 默认只输出元数据：hash、大小、mtime、路径、差异统计（+增 -删 ~改）
- `--full` 才附带差异行，且只针对 drift 条目
- 报告末尾给出「检测到 N 处可同步项」的引导文案；可同步项只统计 `dup`，`drift` 属信息级差异，不再计入

## 典型处理

| 类别 | 建议动作 |
| --- | --- |
| drift | 跨根重复无需处理；需要对比时使用桌面端「技能对比 → 跨根清单」 |
| dup | 保留一份权威版本，其余标记为重复 |
| invalid | 按上表 `errorKind` 修复；Hermes 缩短 description |
| name-path-conflict | 重命名其中一份，或确认哪份应被加载 |
| version-drift | 确认改动后执行 `manage-skills version bump <技能> --note "<原因>"`；或手工补 version |
| unversioned | 若需要版本纪律，在 frontmatter 补 `version`（如 `0.1.0`）作基线后重新扫描；不需要则忽略 |

> `version-drift` 与 `unversioned` 依赖版本历史（`~/.manage-skills/history.jsonl`）。从未扫描过的技能没有基线，不会产生这两类条目。

## 与 CLI 同步计划的差异

`audit` 把跨 Agent 同名不同内容视为信息级「跨根差异」，但 `sync plan`（`buildSyncPlan`）仍会把 spoke 间同名不同 hash 标为 `conflict`。这是有意保留的差异：审计只读，同步计划涉及写盘，冲突状态用于阻止无确认覆盖。执行 `sync plan` 前请按冲突提示处理。
