# manage-skills 使用手册

> 适用版本：桌面端 0.2.2、CLI 0.1.0
> 适用平台：Windows 10 / 11（桌面端）；CLI 支持 Windows / macOS / Linux

## 1. 工具定位

manage-skills 是一个**本地优先、默认只读**的技能治理工具，用来回答三个问题：

| 问题 | 对应功能 |
| --- | --- |
| 我到底拥有哪些技能、指令、记忆、MCP 和 Hooks？ | 盘点扫描、资源目录 |
| 哪些技能内容重复、版本漂移、加载会打架？ | 审计、技能对比、相似组 |
| 我的技能、指令和记忆主要围绕什么主题？ | 主题分布 |
| 各台 Agent（Claude Code / Cursor / Codex / Hermes）之间要不要同步、怎么同步？ | 差异报告、来源审阅、同步队列、备份 |

界面上的浏览、对比、审计全部**只读**；真正写盘的只有五处：同步执行、备份清理、差异报告导出、审计忽略项、主题分布忽略词。其余写操作（升版本、打标签、评测、提升到权威库）走 CLI。

## 2. 安装与启动

### 2.1 桌面端（Windows）

1. 打开 GitHub Releases，下载 `manage-skills_<版本>_x64-setup.exe`。
2. 双击安装。若 Windows 弹出「已保护你的电脑」，点「更多信息」→「仍要运行」。
3. 首次启动后，点击右上角的 **扫描刷新**，生成第一份索引。

> 桌面端不联网；只有配置了 git 源仓库或点了「检查更新」时才发起网络请求。

### 2.2 命令行

```bash
# 免安装试用
npx manage-skills scan

# 全局安装后可用短命令 msk
npm install -g manage-skills
msk scan
```

CLI 需要 Node.js 20 及以上。桌面端与 CLI 共用 `~/.manage-skills/` 下的索引与配置，两边可以混用。

## 3. 界面速览

![概览页](images/manual/01-overview.png)

界面分为三块：

| 区域 | 内容 | 说明 |
| --- | --- | --- |
| 左侧导航 | 资源 / 治理 / 系统 三组，分组标题可点击折叠 | 数字是各页面的条目数，审计角标只统计 invalid 技能 |
| 顶部页头 | 页面标题、索引生成时间与扫描入口 | 索引时间悬浮可看完整时间；「重新读取索引」收在扫描按钮右侧的下拉里 |
| 主区域 | 当前功能页 | 扫描与刷新入口统一在右上角，不再重复出现在页面底部 |

侧栏底部的主题图标用于切换：跟随系统 → 浅色 → 深色，循环切换。

### 数据放在哪里

| 路径 | 内容 |
| --- | --- |
| `~/.manage-skills/index.json` | 技能索引（桌面端与 CLI 共用） |
| `~/.manage-skills/history/` | 技能版本历史与全文快照 |
| `~/.manage-skills/backups/<时间戳>/` | 每次同步前的完整备份 |
| `~/.manage-skills/translations.json` | 中文译文 |
| `~/.manage-skills/config.json` | 共享配置（向量、相似度阈值等） |
| `~/.manage-skills/desktop-settings.json` | 桌面端授权扫描根 |

具体路径以「设置 → 基本信息」为准。

## 4. 功能逐页说明

### 4.1 概览

一屏看完资产规模和待处理事项，不触发相似度或向量计算。

- 上排六个数字卡：技能、指令、记忆、MCP、Hooks、子代理，点击直达对应页面。
- 下排五类治理卡：同名加载冲突、待执行同步、无效技能、内容已过期、待审技能。有数量时卡片变黄/红，点击可跳转到已过滤的列表。
- 首次使用且没有索引时，概览显示「开始扫描」引导卡。
- 右上角的「扫描刷新」重新遍历所有 Agent 目录；「查看审计」进入审计页。

### 4.2 技能

![技能列表](images/manual/02-skills.png)

列表能力：

| 操作 | 用法 |
| --- | --- |
| 搜索 | 同时匹配技能名、描述、英文原文与中文译文 |
| 来源筛选 | 按 Agent（claude-code / cursor / codex / hermes）或按已接入的源仓库过滤 |
| 状态筛选 | 全部 / 正常 / 无效（frontmatter 解析失败）/ 已过期（源文件变化） |
| 标签筛选 | 点击标签逐个叠加，多个标签取「同时满足」 |
| 分页 | 每页 20 / 50 / 100 条，页码按页面独立记忆 |

卡片说明：

- 名称旁的小圆标「中」表示该技能有可用中文译文。
- 卡片第一行是名称与状态；第二行是描述（最多两行）；第三行是来源、版本、修改时间与标签。
- 卡片右侧「…」菜单提供查看详情、复制路径、打开所在文件夹；**提升到 hub** 也收在这里，并且只在设置中配置了目标权威仓库后才出现。工具只写文件，不 commit / push。
- 同名不同路径的技能会各占一张卡，避免被合并隐藏。

点击卡片打开右侧详情抽屉：

![技能详情](images/manual/03-skill-detail.png)

抽屉展示完整 `SKILL.md` 原文（含 frontmatter）、绝对路径、来源、标签、状态与修改时间，并提供「版本历史 / 打开所在文件夹 / 复制路径 / 复制全文」四个操作。详情**只读**，不提供编辑或同步按钮。

### 4.3 只读资源：指令 / 记忆 / MCP / Hooks / 子代理

![指令列表](images/manual/15-commands.png)

五类资源共用一套列表与详情交互：

- 顶部固定提示「仅供查看，不支持同步或编辑」。
- 搜索框匹配文件名、完整路径与来源 Agent；来源下拉只列出该类别实际存在的 Agent。
- 点击条目打开只读详情抽屉，显示大小、修改时间和文件全文（超过 2 MB 会截断并提示）。

### 4.4 审计

![审计汇总](images/manual/04-audit.png)

审计把问题分成六类，只读展示：

| 类别 | 含义 | 建议动作 |
| --- | --- | --- |
| 跨根差异（drift） | 同名技能在不同 Agent 下内容不一致 | 到「技能对比」比较后统一；跨根重复属正常，可忽略 |
| 不同名同内容（dup） | 内容完全相同、名字不同 | 保留一份权威版，其余归档 |
| 无效技能（invalid） | 文件损坏、编码错误、frontmatter 缺失或 YAML 损坏 | 按卡片上的原因修复 `SKILL.md` |
| 同名同路径冲突 | 同一 Agent 内重名，可能被静默覆盖 | 到「技能对比 → 加载冲突」逐条选边 |
| 版本未升号（version-drift） | 曾声明 version 的技能内容变了但版本没升 | 用 `manage-skills version bump` 补升号 |
| 未声明版本（unversioned） | 从未声明 version，内容已变化 | 需要版本纪律就补 `version` 基线，否则忽略 |

无效技能会标明具体原因：NUL 填充、内容为空、非 UTF-8 编码、YAML 损坏、缺少 frontmatter、读取失败、符号链接失效，并给出对应处理建议。

点击类别卡片会跳到已按路径过滤的技能列表，状态筛选自动选中该类别；也可以逐条「复制处理建议」或「打开所在文件夹」。确认无需处理的条目点「忽略」，它不再计入报告和计数；内容再次变化后会自动重新出现。撤销在「设置 → 已忽略的审计项」。

页面上的「重新检测」会重新读取当前索引并计算。

> 审计不会修改任何技能文件；忽略记录单独保存在 `~/.manage-skills/audit-suppressions.json`。升号和修复需要你手工或通过 CLI 完成。

### 4.5 技能对比

![技能对比](images/manual/05-compare.png)

两个 Tab：

- **跨根清单**：选择左右两个 Agent，按「仅左侧 / 仅右侧 / 两侧共有」分组。两侧同名但内容不同的技能提供「对比」，打开双栏、行号对齐、差异高亮的阅读视图，默认同步滚动，可切换为独立滚动。
- **加载冲突**：只列同一 Agent 内同名且内容不同的技能，可逐条选边（选边只记录在队列里，不写盘）。

### 4.6 相似组

![相似组](images/manual/06-similar.png)

- 后台 Web Worker 计算相似度，按分数从高到低展示相似组。
- 「展示阈值」滑块控制最少显示多少分（默认 0.60），调整后即时生效，也会同步给 CLI 的审计。
- 每组可展开查看描述分、正文分与链式提示；可「加入同步队列」或标记「不是重复」（标记后可在设置页撤销）。
- 每一对相似关系提供「并排对比」：上方对照名称、来源、路径、版本、标签、描述与内容 hash，下方双栏展示两份 SKILL.md 的差异（行号对齐、差异高亮、默认同步滚动）；弹窗内可直接保留某一侧加入队列或标记不是重复。
- 优先使用本机向量模型 `bge-small-zh-v1.5` 做语义补充；**模型不可用时自动回退为纯词法**，并在顶部显示黄色提示，不影响使用。

### 4.7 主题分布

![主题分布](images/manual/16-insights.png)

治理 → 主题分布，用于看技能、指令与记忆主要围绕什么主题：

- 从技能名称/描述/正文、指令（`.claude/commands` 等）与记忆（`CLAUDE.md`、`.cursor/rules` 等）中提取高频词生成词云，字号反映出现频次。
- 顶部可切换「全部 / 技能 / 指令 / 记忆」，也可按来源 Agent 过滤；「重新统计」会跳过缓存重新读取。
- 点击词云中的词或「高频词」标签，列出包含该词的文档（最多前 100 个），可直接打开只读详情。
- 仍有无效词时，在词条详情里点「忽略此词」；忽略列表存到 `~/.manage-skills/insight-stopwords.json`，词云上方可展开「管理」逐个恢复。
- 只读取已授权路径；超过 2 MB 或读取失败的文件会跳过并提示数量。统计结果只保存在内存，不写盘（忽略词表除外）。

### 4.8 差异报告

![差异报告](images/manual/07-hubdiff.png)

与一个**本地 hub 目录**做 hub-and-spoke 对比：

1. 点「选择本地 HUB 目录」，用系统对话框选中权威技能目录（仅本次会话授权只读）。
2. 可选「附带技能正文」；默认报告脱敏，不打印全文。
3. 点「运行对比」，结果分「仅在 HUB / 仅在 Agent / 同名不同内容」三类。
4. 「导出 MARKDOWN」或「导出 JSON」，文件写入 `~/.manage-skills/reports/`。

远程 git hub 请用 CLI：`manage-skills diff --hub <git-url>`。

### 4.9 来源审阅

![来源审阅](images/manual/08-sources.png)

接入 git 源仓库后，上游新增或修改的技能会标为 `unreviewed`（待审）：

1. 在「设置 → 源仓库」添加 git 地址，首次接入需要确认并拉取。
2. 回到「来源审阅」，从下拉框选择源。
3. 勾选要采纳的技能，可对个别目录点「确认勾选」时跳过。
4. 确认后技能进入索引，才会出现在同步计划中。

未审技能不会进入任何同步计划，这是刻意的安全闸门。

### 4.10 同步队列

![同步队列](images/manual/09-sync.png)

队列里的条目来自「加载冲突」的选边和「相似组」的加入操作。

1. 点「预演」查看将要写入的文件清单（不写盘）。
2. 点「确认并执行」，执行前自动把受影响文件备份到 `~/.manage-skills/backups/<时间戳>/`，再原子写入。
3. 完成后结果页提供一键复制的恢复命令。

### 4.11 备份

![备份](images/manual/10-backup.png)

- 列出 `~/.manage-skills/backups/` 下的所有备份，默认永久保留。
- 「保留最近份数」默认 50；点「预览清理」先看将删除哪些，再二次确认删除。
- 清理只删除 `~/.manage-skills/backups/` 内的子目录，越界路径会被后端拒绝。

### 4.12 设置

![设置](images/manual/11-settings.png)

| 分区 | 用途 |
| --- | --- |
| 外观 | 跟随系统 / 浅色 / 深色 |
| 源仓库 | 添加 git 技能源，查看添加与拉取状态 |
| 目标权威仓库 | 配置 HUB 的 git 地址与本地 clone 路径（`promote` 的落点） |
| 向量嵌入 | 本机模型名、维度、远程 OpenAI 兼容端点开关 |
| 中文译文 | 导出待翻译 JSON、导入译文 JSON，显示当前译文条数 |
| 基本信息 | 数据目录、共享配置、桌面授权配置、应用版本 |
| 软件更新 | 检查 GitHub Releases 新版本并安装 |
| 已授权扫描根 | 管理额外授权目录，可移除 |
| 相似度展示阈值 | 与 CLI 审计共享，默认 0.60 |
| 已忽略的相似对 | 撤销「不是重复」的标记 |

![设置下半部分](images/manual/12-settings-more.png)

深色主题效果：

![深色设置页](images/manual/13-settings-dark.png)

![深色概览](images/manual/14-overview-dark.png)

## 5. 典型任务

### 5.1 第一次盘点并清理重复

1. 启动桌面端 → 概览页右上角点「扫描刷新」，等待索引进度条结束。
2. 打开「审计」，先看「不同名同内容」和「无效技能」。
3. 打开「相似组」，阈值调到 0.85 左右，只处理高分重复；拿不准的点「加入同步队列」后再预演确认。
4. 同步执行后，到「备份」页确认备份已生成。

### 5.2 接入一个 git 技能仓库

```bash
npx manage-skills source add https://github.com/you/skills.git --label 我的技能库 --confirm
npx manage-skills source pull
npx manage-skills source review <source-id>       # 交互式审阅，也可在桌面端操作
```

桌面端操作对应「设置 → 源仓库」+「来源审阅」。

### 5.3 把技能提升到权威仓库

1. 设置页配置「目标权威仓库」的 git 地址与本地 clone 路径。
2. 技能列表里点卡片右侧「…」→「提升到 hub」。
3. 到 clone 目录手工 `git add / commit / push`——工具不代替你提交。

### 5.4 版本历史与效果评测（CLI）

```bash
# 查看时间线
npx manage-skills history show pdf-toolkit

# 显式升号并写说明
npx manage-skills version bump pdf-toolkit --kind patch --note "调整触发词"

# 对比最近两版的效果（用例放在 <技能目录>/evals/cases.json）
npx manage-skills eval compare pdf-toolkit --runs 1 --yes
```

### 5.5 给英文技能补中文译文

```bash
npx manage-skills translate export --out pending.json   # 导出待翻译清单
# 翻译 pending.json 后
npx manage-skills translate import translated.json
```

桌面端也可在「设置 → 中文译文」里导出与导入。译文按技能路径 + 内容 hash 关联，技能内容变化后旧译文自动视为过期并回退原文。

### 5.6 定期清理备份

```bash
npx manage-skills backup prune --keep 50 --dry-run   # 先看
npx manage-skills backup prune --keep 50             # 再删
```

## 6. CLI 速查

| 命令 | 作用 | 是否写盘 |
| --- | --- | --- |
| `scan` | 扫描全部 Agent 并更新索引 | 只写索引 |
| `audit` | 输出漂移 / 重复 / 无效 / 冲突报告 | 否 |
| `diff --hub <路径或URL>` | 与权威库对比，输出 md / JSON | 否 |
| `classify set <技能> --category <分类>` | 设置分类，默认只写索引 | 可选 |
| `tag add/remove <技能> <标签…>` | 管理标签 | 只写索引 |
| `history` / `history show <技能>` | 查看版本时间线 | 否 |
| `version bump <技能> --kind patch` | 升 frontmatter 版本并记录 | 是 |
| `eval compare <技能>` | 用固定用例对比两版效果 | 临时目录 |
| `translate export/import` | 导出 / 导入中文译文 | 导入时写译文库 |
| `source add/list/pull/review/remove` | 管理 git 源仓库 | 写缓存 |
| `target set/status` | 管理目标权威仓库 | 写配置 |
| `promote <技能>` | 写入目标仓库本地 clone | 是 |
| `sync plan/apply/restore` | 生成计划、执行、从备份恢复 | 执行时写 |
| `backup prune` | 清理旧备份 | 是 |
| `embedding status/rebuild` | 查看 / 重建向量索引 | rebuild 写向量 |

查询类命令（scan / audit / diff / history / source / target / embedding 等）支持 `--json`，输出结构化结果，方便进 CI。

## 7. 隐私与权限

- **100% 本地、零遥测**。CLI 不主动联网；远程向量端点需要显式配置才会访问。
- 桌面端默认只读已授权的 Agent 目录与 `~/.manage-skills/`；未授权路径会被后端白名单拒绝。
- 设置页「已授权扫描根」→「添加扫描根…」用于显式授权额外目录；本地 HUB 目录只在当次会话内获得只读授权。
- 报告默认脱敏：不打印技能正文，除非命令显式传 `--full` 或勾选「附带技能正文」。
- 远程向量默认只发送技能名称与描述；正文要单独开启；API Key 保存在 Windows 凭据管理器（CLI 读取环境变量 `MANAGE_SKILLS_EMBEDDING_API_KEY`）。

## 8. 常见问题

**Q：相似组顶部提示「向量信号不可用」？**
本机模型未加载成功时自动回退词法计算，功能不受影响。若希望恢复向量：确认安装包里带有 `models/bge-small-zh-v1.5` 资源；开发模式可先执行 `npm run model:fetch && npm run model:prepare`。

**Q：扫描不到我的技能？**
先确认技能目录存在（`~/.claude/skills`、`~/.cursor/skills` 等），项目级技能需要在 CLI `scan --cwd <项目根>` 下探测；自定义目录请在设置页「已授权扫描根」里添加授权。

**Q：安装时被 SmartScreen 拦截？**
当前安装包未购买商业代码签名证书。核对下载来源是官方 Releases 后，点「更多信息 → 仍要运行」。

**Q：中文译文不显示？**
译文按内容 hash 关联，技能改动后会过期并回退原文；重新导出、翻译、导入即可。

**Q：为什么「检查更新」提示没有新版本？**
开发模式下不会误报；只有 GitHub Releases 存在更高版本时才会提示。

**Q：同步后想反悔？**
到 `~/.manage-skills/backups/<时间戳>/` 找对应备份，或用同步结果页给出的恢复命令；也可以在「备份」页预览并清理旧备份。
