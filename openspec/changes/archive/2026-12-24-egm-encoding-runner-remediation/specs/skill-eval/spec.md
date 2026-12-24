# Spec Delta

## MODIFIED Requirements

### Requirement: 快照回放执行

系统 SHALL 把待测版本快照放入临时目录的 `.claude/skills/<name>/SKILL.md`，在该临时目录中拉起本机配置的 agent CLI 执行用例；默认命令为 `claude -p --output-format json`，命令模板可配置。评测提示词默认通过子进程 stdin 传入，可通过 `evalRunner.input` 配置为 `stdin` 或 `argv`；配置为 `argv` 时 SHALL 限制提示词长度（超过 20,000 字符时明确报错并提示改用 stdin），且提示词以 `-` 开头时 MUST 先以 `--` 分隔。Windows 上解析到 `.cmd` / `.bat` 的可执行文件 SHALL 通过 `cmd.exe /d /s /c` 并正确转义参数启动，不得直接 spawn 导致 `EINVAL`。单条用例超时或进程失败 MUST 计为未通过，不中断整轮评测。

#### Scenario: 用例执行成功

- **WHEN** 外部 CLI 在超时前正常退出
- **THEN** 系统记录其标准输出，并从 JSON 结果中提取 usage 与 cost

#### Scenario: 用例超时

- **WHEN** 某条用例执行超过其 `timeoutMs`
- **THEN** 系统终止该次执行并将其记为未通过，继续后续用例

#### Scenario: 执行命令不可用

- **WHEN** 配置的命令不存在或无法启动
- **THEN** 系统报错指出命令与配置位置，不产生半途结果文件

#### Scenario: 不触碰真实技能目录

- **WHEN** 评测执行期间
- **THEN** 系统只读写临时目录中的快照副本，真实技能目录内容不变

#### Scenario: 默认经 stdin 传入提示词

- **WHEN** 配置未指定 `input` 或指定为 `stdin`
- **THEN** 提示词写入子进程 stdin，不出现在命令行参数中，长提示词不受 argv 长度限制

#### Scenario: argv 模式保护

- **WHEN** 配置 `input` 为 `argv`
- **THEN** 提示词作为最后一个参数传入；超过 20,000 字符时返回明确失败原因；以 `-` 开头时前补 `--` 防止被当作选项

#### Scenario: Windows 启动 `.cmd` 运行器

- **WHEN** Windows 上解析到的命令是 `.cmd` 或 `.bat` 文件
- **THEN** 通过 `cmd.exe /d /s /c` 正确转义并启动该命令，用例正常执行而不是报 `spawn EINVAL`

#### Scenario: 非法 input 配置

- **WHEN** `evalRunner.input` 不是 `stdin` 或 `argv`
- **THEN** 解析配置时报错，提示合法取值
