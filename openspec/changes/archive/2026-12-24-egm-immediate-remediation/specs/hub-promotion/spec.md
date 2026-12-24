# Spec Delta

## MODIFIED Requirements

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
