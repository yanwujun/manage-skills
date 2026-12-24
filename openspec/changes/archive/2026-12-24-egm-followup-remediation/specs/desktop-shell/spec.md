## ADDED Requirements

### Requirement: 读取授权解析真实路径

系统 SHALL 在读取授权时先做词法路径校验，再解析目标已存在祖先的真实路径并二次校验；解析后的目标 MUST 仍位于授权根（或其真实别名）、hub 会话授权目录、或 WSL 允许的 Agent 目录内；经符号链接/目录联接指向授权范围外的读取 MUST 被拒绝。

#### Scenario: 链接指向授权范围外
- **WHEN** 已授权 Agent 目录下的文件链接指向授权范围外的系统文件
- **THEN** 读取命令拒绝访问并返回指向范围外的明确错误

#### Scenario: 授权根本身为链接
- **WHEN** 某个授权根本身是符号链接或目录联接
- **THEN** 根的真实路径被纳入授权别名，其下正常文件可读写

#### Scenario: `.claude.json` 链接越界
- **WHEN** `~/.claude.json` 是指向授权范围外的文件链接
- **THEN** 读取与写入均被拒绝，不跟随链接目标

### Requirement: IPC 写操作最小化

系统 MUST 把渲染层可调用的写/删权限限定在已知目标：manage 内仅允许已知状态文件、同步备份目录内条目、报告与向量文件；`create_dir`/`remove_dir` 仅允许已知目录；`config.json` 的 `scanRoots` MUST 只能由 Rust 原生对话框命令修改；`copy_file` MUST NOT 以配置文件为目标；`grant_hub_dir` 与译文授权 MUST 校验真实路径。

#### Scenario: 拒绝任意 manage 文件写入
- **WHEN** 渲染层尝试写入 `desktop-settings.json`、`cache/**`、`target/**` 或 `plans/**` 等非白名单路径
- **THEN** Rust 后端拒绝并返回权限错误

#### Scenario: 保留合法写入
- **WHEN** 同步、备份恢复、设置保存、译文导入、报告导出与向量写入分别写其白名单内路径
- **THEN** 写入成功，功能不受收紧影响

#### Scenario: 原生对话框添加和移除扫描根
- **WHEN** 用户在设置页通过系统文件选择器添加或移除扫描根
- **THEN** Rust 命令原子更新 `desktop-settings.json` 与 `config.json.scanRoots`，并刷新当前会话读授权

### Requirement: 桌面 git 命令输入校验

桌面端 Rust git 命令 MUST 在启动 git 前校验 URL 与 revision：仅允许 `https`/`http`/`ssh`/`git` 协议与 `git@host:path` 形式（桌面端拒绝 `file://`），拒绝前导 `-`、空白、控制字符与未知协议；revision 仅允许安全字符集；`git_status` 仅允许源缓存或目标仓库目录；git 子进程 MUST NOT 启用危险协议。

#### Scenario: 拒绝危险 URL
- **WHEN** 渲染层传入 `file:///C:/secret-repo`、`ext::sh -c id` 或 `--upload-pack=evil`
- **THEN** 命令在启动 git 前拒绝并返回明确错误

#### Scenario: 拒绝危险 revision
- **WHEN** diff 请求传入 `--output=/tmp/x` 或含空白/分号的 revision
- **THEN** 命令拒绝，不调用 git

#### Scenario: git_status 目录限制
- **WHEN** 请求对 `~/.claude/skills` 或用户扫描根执行 git_status
- **THEN** 命令拒绝，仅源缓存与目标仓库目录被允许
