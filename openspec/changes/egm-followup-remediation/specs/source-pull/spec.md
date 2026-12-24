## ADDED Requirements

### Requirement: git 仓库地址与 revision 输入校验

系统 SHALL 在执行 git 命令前校验仓库地址与 revision：地址仅允许 `https`/`http`/`ssh`/`git` 协议与严格 `git@host:path` 形式，CLI 额外允许 `file://` 以兼容本地仓库测试，桌面端 MUST 拒绝 `file://`；地址 MUST 拒绝前导 `-`、空白、控制字符、反斜杠与未知协议；revision MUST 为非空、不以前导 `-` 开头且只含安全字符；调用 git 时 MUST 使用 `--` 分隔地址/路径参数。

#### Scenario: 拒绝选项注入地址
- **WHEN** 用户添加源时传入 `--upload-pack=evil` 或 `ext::sh -c id`
- **THEN** 系统在写配置和调用 git 前返回明确错误

#### Scenario: CLI 兼容本地 file 仓库
- **WHEN** CLI 用户添加 `file:///tmp/repo` 源
- **THEN** 校验通过并正常克隆、拉取、审阅与提升

#### Scenario: 桌面拒绝 file 协议
- **WHEN** 桌面端添加 `file:///C:/secret-repo` 源或保存 `file://` 目标仓库
- **THEN** 桌面端拒绝，不调用 git、不写入配置

#### Scenario: 拒绝危险 revision
- **WHEN** 审阅 diff 传入 `--output=/tmp/x` 或含空白的 revision
- **THEN** 系统拒绝，不调用 git
