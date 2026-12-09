# Spec Delta

## ADDED Requirements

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
