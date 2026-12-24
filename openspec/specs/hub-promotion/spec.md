# hub-promotion Specification

## Purpose
把用户确认保留的技能显式写入目标权威仓库的本地 clone，形成可审阅、可手动推送的 hub，同时避免误发布与同名覆盖。

## Requirements

### Requirement: 目标仓库配置与本地 clone

系统 SHALL 从 `~/.manage-skills/config.json` 的 `targetRepo` 读取目标仓库 URL；未指定本地路径时使用 `~/.manage-skills/target/<repo-name>/`，目录不存在时通过本机 git 克隆。

#### Scenario: 首次配置目标仓库

- **WHEN** 用户配置目标仓库 URL 且本地 clone 不存在
- **THEN** 系统克隆到默认路径，并在设置页展示该路径与当前分支

#### Scenario: 本地 clone 已存在

- **WHEN** 目标仓库的本地 clone 已存在
- **THEN** 系统直接复用，不重复克隆

### Requirement: 显式提升

系统 SHALL 只在用户对某个技能执行「提升到 hub」时写入目标仓库；在相似组中执行「保留」或生成归档队列 MUST NOT 写入目标仓库。

#### Scenario: 保留不写 hub

- **WHEN** 用户在相似组中选择保留某个技能
- **THEN** 只更新本地选择状态，目标仓库的本地 clone 不产生任何文件变化

#### Scenario: 提升技能

- **WHEN** 用户对已审技能点击「提升到 hub」
- **THEN** 该技能目录被复制到目标仓库本地 clone 的 `kept/` 下

### Requirement: 提升内容完整性

系统 SHALL 复制技能目录下的全部文件（`SKILL.md` 与脚本、资源等附属文件），MUST NOT 只复制 `SKILL.md`。

#### Scenario: 带附属脚本的技能

- **WHEN** 被提升的技能目录包含 `scripts/` 下的脚本文件
- **THEN** 目标仓库对应目录包含同样的脚本文件

#### Scenario: 空目录与符号链接

- **WHEN** 技能目录包含空子目录或符号链接
- **THEN** 空目录被保留，符号链接不被跟随，越界目标不被复制

### Requirement: 目录布局与同名冲突

系统 SHALL 把提升的技能写入 `kept/<skill-name>/`；同名技能来自不同来源时，后写入者使用 `kept/<skill-name>--<source-id>/`，不得覆盖已有目录。`<skill-name>` SHALL 为非空单段安全名称，MUST NOT 为 `.`、`..`、包含 `/`、`\`、`:` 或控制字符；解析 `..` 与父目录真实路径后，目标目录 MUST 仍位于目标仓库的 `kept/` 下，校验失败时提升被拒绝且不产生任何写入。

#### Scenario: 不同来源同名技能

- **WHEN** 两个源各有一个名为 `pdf-helper` 的技能被提升
- **THEN** 两个目录分别存在，第二个带 `--<source-id>` 后缀

#### Scenario: 同来源更新

- **WHEN** 同一来源的同名技能再次被提升且内容已变化
- **THEN** 覆盖该来源此前写入的同名目录，不生成新后缀目录

#### Scenario: 非法技能名被拒绝

- **WHEN** 待提升技能的 frontmatter `name` 为 `../../outside`、`a/b`、`C:evil` 或包含控制字符
- **THEN** 提升被拒绝并说明名称非法，目标仓库内外的任何位置都不产生新目录或文件

#### Scenario: 提升目标逃逸仓库

- **WHEN** 计算出的目标目录解析 `..` 或父目录符号链接后位于目标仓库 `kept/` 之外
- **THEN** 提升在写入临时目录或替换既有目录之前被拒绝，仓库外路径不受影响

### Requirement: 不自动提交或推送

系统 MUST NOT 执行 `git add`、`git commit`、`git push`；提升完成后只展示本地 clone 路径、变更文件清单与建议的提交推送命令。

#### Scenario: 提升后查看状态

- **WHEN** 一次提升完成
- **THEN** 界面显示本地 clone 中未提交的文件数，并提供可复制的提交与推送命令

#### Scenario: 工具不持有推送凭据

- **WHEN** 目标仓库需要认证
- **THEN** 认证由用户手动执行 git 命令完成，工具不请求或保存目标仓库凭据

### Requirement: 提升前置校验

系统 SHALL 只允许提升已审技能；`unreviewed` 技能 MUST 被拒绝，并在结果中说明原因。索引条目 SHALL 记录来源 URL、来源 source-id 与 LICENSE 声明，供追溯。

#### Scenario: 拒绝未审技能

- **WHEN** 用户尝试提升一个 `unreviewed` 技能
- **THEN** 提升被拒绝，目标仓库不产生文件

#### Scenario: 记录来源

- **WHEN** 技能提升成功
- **THEN** 索引中该技能的来源 URL、source-id 与 LICENSE 声明可被查看

### Requirement: 写入范围限制

系统 SHALL 只写入目标仓库本地 clone 的 `kept/` 子目录，MUST NOT 修改该 clone 中的其他路径；写入前 SHALL 校验目标目录及其父目录真实路径均位于目标仓库的 `kept/` 内，提升替换所需的临时目录与备份目录同样 MUST 位于允许写入范围内。

#### Scenario: 目标仓库已有其他内容

- **WHEN** 本地 clone 中存在 `README.md` 或用户自己的其他目录
- **THEN** 提升过程不修改这些文件

#### Scenario: 写入中断

- **WHEN** 复制过程中进程被终止
- **THEN** 不留下半截技能目录，下次提升可重新执行

#### Scenario: 越界路径在替换前被拒绝

- **WHEN** 提升名称或路径经归一化后指向 `kept/` 之外，或目标父目录为越界符号链接
- **THEN** 不创建临时目录、不移动既有目录、不写入备份，提升直接失败
