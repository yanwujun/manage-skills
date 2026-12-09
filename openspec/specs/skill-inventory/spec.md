# skill-inventory Specification

## Purpose
把本机分散在各 agent 实例中的技能完整盘点成一份可查询、可增量刷新、可被后续命令与桌面端复用的清单索引，并保留无效文件与失效条目的可见性。

## Requirements

### Requirement: frontmatter 容错解析

系统 SHALL 解析每个 SKILL.md 的 YAML frontmatter，提取 name、description、category、tags、version；解析失败 MUST NOT 使扫描崩溃。

#### Scenario: 正常 frontmatter

- **WHEN** 技能文件的 frontmatter 合法且包含 name 与 description
- **THEN** 系统记录这些字段并纳入正常技能清单

#### Scenario: frontmatter 缺失或 YAML 损坏

- **WHEN** 技能文件没有 frontmatter，或 frontmatter 不是合法 YAML
- **THEN** 系统将该技能标记为 `invalid` 并单独列出，扫描继续

#### Scenario: 缺少可选字段

- **WHEN** frontmatter 仅有 name，缺少 category / tags / version
- **THEN** 系统正常收录，缺失字段留空，不判为 invalid

### Requirement: 全量扫描与摘要输出

系统 SHALL 在一次 `scan` 中遍历全部已探测实例，并在终端输出摘要表（实例、技能数、invalid 数、耗时）。

#### Scenario: 规模化扫描

- **WHEN** 用户在本机约 500 份技能、4 个 agent、WSL 与 Windows 双 OS 环境执行一次 `scan`
- **THEN** 扫描在 30 秒内完成且不崩溃

#### Scenario: 无任何 agent 环境

- **WHEN** 机器上不存在任何已支持 agent 的目录
- **THEN** 系统输出「未发现」的友好提示并正常退出，不以错误码失败

### Requirement: 中央 sidecar 索引

系统 SHALL 把扫描结果持久化到 `~/.manage-skills/index.json`，以「路径 + 内容 hash」关联源文件，记录清单、hash、mtime、分类与标注。

#### Scenario: 首次扫描建立索引

- **WHEN** 用户首次执行 `scan`
- **THEN** 系统创建 `~/.manage-skills/index.json` 并写入全部技能条目

#### Scenario: 索引写入失败

- **WHEN** 索引文件无法写入（如磁盘只读或权限不足）
- **THEN** 系统报告明确错误并保留终端摘要输出

### Requirement: 增量刷新与失效标记

系统 SHALL 在重复扫描时按 hash 与 mtime 增量更新索引，并对源文件已不存在的条目标记 `stale`。

#### Scenario: 文件内容变更

- **WHEN** 某技能文件内容变化后再次执行 `scan`
- **THEN** 该条目 hash 与 mtime 更新，分类与手工标注保留

#### Scenario: 文件被删除

- **WHEN** 索引中的技能源文件已不存在
- **THEN** 该条目被标记 `stale`，不静默丢弃

### Requirement: 只读默认

系统 SHALL 在扫描与索引过程中不改动任何用户技能文件。

#### Scenario: 扫描不写源文件

- **WHEN** 用户执行 `scan`
- **THEN** 所有 SKILL.md 的 mtime 与内容保持不变

#### Scenario: 写入范围受限

- **WHEN** 系统需要持久化任何数据
- **THEN** 写入仅发生在 `~/.manage-skills/` 目录内

### Requirement: 只读来源纳入索引

系统 SHALL 在扫描时把已确认源仓库的技能合并进 `~/.manage-skills/index.json`，条目记录 `origin: source`、`sourceId`、`sourceUrl` 与相对路径，并与本机 Agent 技能区分展示。

#### Scenario: 源技能进入索引

- **WHEN** 一个源仓库完成首次接入确认
- **THEN** 其技能以 `origin: source` 进入索引，携带 sourceId 与 sourceUrl

#### Scenario: 本机与来源同名技能

- **WHEN** 本机 Agent 与源仓库各有一个同名技能
- **THEN** 索引保留两条独立条目，不互相覆盖

### Requirement: 未审状态持久化

系统 SHALL 在索引条目中记录 `unreviewed` 与 `reviewedHash`；重复扫描、应用重启与标签刷新 MUST NOT 清除这两个字段。

#### Scenario: 扫描刷新保留未审状态

- **WHEN** 用户对已有 `unreviewed` 技能的索引执行一次扫描刷新
- **THEN** 该技能仍为 `unreviewed`，已审技能的 `reviewedHash` 不变

#### Scenario: 内容回到已审版本

- **WHEN** 某技能内容 hash 与 `reviewedHash` 相同
- **THEN** 该技能不再标记为 `unreviewed`

### Requirement: 源移除后的条目处理

系统 SHALL 在用户移除某个源时，把该源对应的索引条目标记为 `stale`，MUST NOT 静默删除条目或保留为可同步状态。

#### Scenario: 移除源仓库

- **WHEN** 用户从 `sources` 移除一个源
- **THEN** 该源原有条目标记为 `stale`，不再出现在可同步技能中

#### Scenario: 重新加入同一源

- **WHEN** 用户重新加入此前移除的同一 URL
- **THEN** 原有条目的 `stale` 标记被清除，已审 hash 继续复用

### Requirement: 目录符号链接跟随

系统 SHALL 在扫描时跟随目录符号链接，进入链接指向的目录继续查找 `SKILL.md`；通过链接发现的技能 MUST 记录 `link: "symlink"` 与指向的真实路径 `linkTarget`。

#### Scenario: 技能目录是符号链接

- **WHEN** `~/.cursor/skills/<name>` 是指向 `~/.config/magpie/library/skills/<name>` 的目录链接
- **THEN** 该目录下的 `SKILL.md` 被收录，条目带 `link: "symlink"` 与解析后的 `linkTarget`

#### Scenario: 技能文件是符号链接

- **WHEN** 某个 `SKILL.md` 本身是符号链接且目标可读
- **THEN** 系统读取目标内容，条目带 `link: "symlink"` 与 `linkTarget`

#### Scenario: 链接目标不存在

- **WHEN** 目录或 `SKILL.md` 的链接目标已不存在
- **THEN** 该条目标记为 `invalid`，`linkBroken` 为真，扫描继续

#### Scenario: 链接目录内继续递归

- **WHEN** 链接指向的目录下还有分类子目录
- **THEN** 系统在链接目标内按既有深度限制继续递归，不因链接中断

### Requirement: 真实路径去重与防环

系统 SHALL 以目录与技能文件的真实路径作为去重键：同一真实目录在一次扫描中 MUST 只遍历一次，同一真实 `SKILL.md` MUST 只产生一条记录；检测到链接环时必须停止递归且不报错。

#### Scenario: 两个链接指向同一目录

- **WHEN** 两个不同名称的链接目录指向同一个真实技能目录
- **THEN** 该技能只出现一次，另一条链接不产生重复记录

#### Scenario: 链接环

- **WHEN** 目录 A 链接到 B，B 又链接回 A
- **THEN** 系统在第二次遇到同一真实路径时停止，扫描正常结束

#### Scenario: 同一技能经直连与链接出现

- **WHEN** 同一 `SKILL.md` 既被直连路径扫描到，也被父目录链接扫描到
- **THEN** 只保留先到达的一条记录，不重复计入技能总数

### Requirement: 生成目录跳过

系统 SHALL 在递归扫描时跳过名为 `.skills` 的目录，不把其中的 `SKILL.md` 当作独立技能收录。

#### Scenario: Magpie 路由包内的副本

- **WHEN** 某个技能目录下存在 `.skills/<name>/SKILL.md` 副本
- **THEN** 这些副本不进入索引，技能总数不受影响

#### Scenario: 普通技能目录含同名子目录

- **WHEN** 任一扫描根下的子目录名为 `.skills`
- **THEN** 系统一律跳过，不读取其中内容

### Requirement: 生成物识别与标记

系统 SHALL 识别 Magpie 生成的技能路由索引（`magpie-skills`），并在索引条目上记录生成物标记，供审计与相似度排除。

#### Scenario: 识别路由索引

- **WHEN** 某 `SKILL.md` 的目录名为 `magpie-skills`、frontmatter name 为 `magpie-skills` 且正文为路由清单
- **THEN** 该条目记录生成物标记，仍保留在技能列表中可查看

#### Scenario: 同名但不是路由

- **WHEN** 用户手写的技能名为 `magpie-skills`，但正文不是路由清单
- **THEN** 系统不标记为生成物，按普通技能处理

#### Scenario: 标记随索引持久化

- **WHEN** 路由索引内容随技能库变化而更新并再次扫描
- **THEN** 该条目仍带生成物标记，不会因内容变化退化为普通技能
