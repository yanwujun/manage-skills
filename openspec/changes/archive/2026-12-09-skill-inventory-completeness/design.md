# Design

## Context

参见 `proposal.md` 的「Why」。当前实现的关键约束：

- `FileSystemReader` 只暴露 `stat` / `lstat` / `readDir`，没有 `realpath`；`FsEntry` 不区分符号链接。
- Node 侧 `readDir` 用 `Dirent.isDirectory()`，Rust 侧 `read_dir` 用 `file_type().is_dir()`，两者对指向目录的链接都返回 false，因此扫描器在 `collectSkillFiles` 中直接跳过。
- 桌面端 `AppState` 的读授权根来自 `desktop-settings.json`，与 `config.json` 的 `scanRoots` 是两套数据；桌面端扫描也不调用 `resolveScanRoots`。
- Tauri 的 `stat` 用 `symlink_metadata`（不跟随），不能用来判断链接目录的类型；`read_dir` 是唯一能带出「链接目标是不是目录」的入口。
- 索引由整份 JSON 持久化，新增可选字段不需要迁移 schema。

## Goals / Non-Goals

**Goals:**

- 桌面端与 CLI 对同一份 `config.json` 解析出同一组扫描实例。
- 目录链接可被扫描，且按真实路径去重、遇到环能终止。
- `.skills/` 副本不重复计入；Magpie 路由索引可见但不污染审计与相似度。

**Non-Goals:**

- 不引入中央技能库、路由器安装、技能分派或 lockfile。
- 不改变 `.agents/skills` 的归属模型（仍是用户配置扫描根，而不是某个 agent 的内置根）。
- 不改变技能写入、同步、升级、历史快照逻辑。
- 不把生成物从技能列表中隐藏。

## Decisions

### 1. 文件系统能力：`realpath` 与 `isSymbolicLink`

- `FileSystemReader` 增加可选 `realpath(path): Promise<string | null>`；`FsEntry` 增加可选 `isSymbolicLink`。
- Node 侧：`fsp.realpath`；`readDir` 补充 `entry.isSymbolicLink()`。对链接项额外 `fsp.stat(child)`（跟随）填充 `isFile` / `isDirectory`，让上层无需再做类型判定。
- Tauri 侧：新增 `realpath` 命令，复用现有 `canonical_string`，返回前用 `normalize_str` 去掉 `\\?\` 前缀；读取授权只校验传入路径（不返回文件内容，不额外授权链接目标）。`read_dir` 对链接项用 `fs::metadata`（跟随）填充 `is_directory`，并输出 `is_symlink`。
- 内存文件系统同步实现 `realpath` 与目录链接模型，保证单测可覆盖环与重复。

备选：在 core 里对每个链接项调用 `lstat` + `stat` 判断。Tauri 的 `stat` 不跟随链接，会得到错误结论，因此改由各 `readDir` 实现负责跟随。

### 2. 遍历算法：每实例一份真实路径集合

`collectSkillFiles` 改为携带扫描上下文：

- 初始化 `visitedDirs`：`realpath(instance.root)` 可用时以其为种子，否则用规范化根路径。
- 对每个子项：普通目录直接递归；链接项由 `readDir` 已标注的目标类型决定是目录还是文件。
- 进入目录前计算 `realpath(child)`，失败时退回规范化 `child`；键在 Windows 下小写化。键已存在则跳过（防环、防重复遍历）。
- 每个 `SKILL.md` 同样以真实路径为键去重，先到达者保留。
- 递归经过链接时把 `viaLink` 与链接目录路径传给 `readSkill`，使条目记录 `link: "symlink"` 与 `linkTarget`（文件的真实路径）；直接链接到 `SKILL.md` 的情况沿用现有 `lstat` 判断并补 `linkTarget`。
- 深度限制沿用现有 `maxDepth`，链接目录消耗一层，避免链接环绕过深度上限。

备选：只在 `realpath` 可用时跟随链接。保留「无 `realpath` 时退化为规范化路径」的降级，避免自定义 `FileSystem` 实现直接失效。

### 3. 生成目录跳过与生成物识别

- `collectSkillFiles` 遇到名字为 `.skills` 的目录（含链接目录）一律跳过。
- 生成物识别放在 `readSkill` 解析之后，三个条件同时满足才标记：
  1. 路径所在目录名为 `magpie-skills`；
  2. frontmatter `name` 为 `magpie-skills`；
  3. 正文包含路由清单特征（每项一行 `SKILL.md: <路径>`）。
- `SkillRecord` 增加 `generated?: 'magpie-router'`。索引整份 JSON 持久化，无需 schema 迁移。
- 审计：`buildAuditReport` 入口先过滤 `generated` 记录，所有分类与计数自然排除。
- 相似度：`computeSimilarity` 在构建 `prepared` 与计算 `sourceDigest` 之前过滤 `generated`，缓存摘要也随之一致。

备选：仅按目录名识别。会同名误伤用户手写技能，因此要求三条特征同时成立。

### 4. 桌面端与 CLI 的实例解析统一

- `scanAndSaveIndex` 先 `loadConfig`，再 `resolveScanRoots(discovered, config, env)`，最后 `scanInstances`；源仓库合并逻辑保持不变。
- `env.pathExists` 改为基于 `stat` 的可用性检查（异步转同步不可行时，保留恒真并在 `resolveScanRoots` 内用 `fs.stat` 复核根目录；至少保证不存在的根不产生记录）。
- 桌面端「添加扫描根」：先写共享 `config.json` 的 `scanRoots`（新增 core 配置写入函数，保留其它字段、按规范化路径去重、解析失败拒绝覆盖），再调用 Tauri `allow_root`。
- 桌面端读授权：`AppState` 增加 `config_roots`（启动时从 `config.json` 读取 `scanRoots[].path`，规范化去重），`policy()` 使用 `settings_roots ∪ config_roots`；`list_allowed_roots` 返回并集；`allow_root` 继续只写 `desktop-settings.json`；`remove_root` 同时从内存并集与 `desktop-settings.json` 移除，配置文件由前端调用 core 函数同步删除。
- 提供 `reload_roots`（或在 `allow_root` 内重读配置）以便前端写完 `config.json` 后立即生效。

备选：只让桌面端扫描 `desktop-settings.json` 的根（拒绝）。CLI 永远看不到桌面端新增的根，与验收口径「两端一致」冲突。

### 5. 去重键的大小写语义

`ScanOptions` 增加 `caseInsensitive?: boolean`，由调用方按平台传入（CLI 用 `env.platform === 'win32'`，桌面端恒为 true）。core 不直接读平台全局变量，保持可测试。

## Risks / Trade-offs

- [Rust `realpath` 返回 `\\?\` 前缀导致去重键不一致] → 命令出口统一 `normalize_str`，core 再走 `normalizePath`。
- [链接目录让同一技能以两个路径出现，用户不理解为何只剩一条] → 条目保留 `linkTarget`，详情页可展示真实位置；列表仍显示链接路径。
- [`.skills` 恰好是用户真实技能目录] → 该名字是 Magpie 路由包的固定约定，按约定跳过；在文档中注明。
- [路由识别误伤手写技能] → 三条特征同时满足才标记；不满足则按普通技能处理。
- [桌面端配置根与授权根双写失败导致不一致] → 写配置成功后才授权；任一失败给出错误提示，不静默继续。
- [链接环或超深目录导致扫描变慢] → 真实路径集合 + 深度上限双保险；`realpath` 失败直接跳过该目录。
- [旧索引没有新字段] → 字段均可选，重新扫描后补齐；旧客户端读新索引会忽略未知字段。

## Migration Plan

1. 先发布包含底层能力与扫描逻辑的版本，确保 CLI 与桌面端使用同一套代码。
2. 在本机 `~/.manage-skills/config.json` 增加 `~/.agents/skills` 扫描根（`agent: "custom"`，`label` 说明为共享技能目录），重启桌面端或执行一次 CLI `scan`。
3. 执行一次全量扫描，核对 `.agents` 39 项与 `.cursor` 11 个链接技能进入索引，重复/环无重复记录。
4. 回滚：移除该扫描根并重新扫描；索引中对应条目标记 `stale`，不影响其他实例。

## Open Questions

无。生成物是否在列表加视觉标识属于展示层，不改变规格与任务拆分，可在实现时按现有详情页信息决定。
