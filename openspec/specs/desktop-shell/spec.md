# desktop-shell Specification

## Purpose
提供桌面应用的外壳与生命周期，负责窗口、启动扫描、路径授权与 WSL 实例探测，并把文件系统能力以受控方式交给 core 引擎。

## Requirements

### Requirement: 按需启动与退出

系统 SHALL 以桌面应用形式运行，关闭主窗口即退出进程，不提供托盘常驻或开机自启。

#### Scenario: 关闭窗口

- **WHEN** 用户关闭主窗口
- **THEN** 应用进程退出，不在后台保留运行

#### Scenario: 启动应用

- **WHEN** 用户启动应用
- **THEN** 窗口打开并开始加载索引，界面在数据加载完成前保持可交互

### Requirement: 启动加载与刷新

系统 SHALL 启动时读取 sidecar 索引快速呈现界面，并在后台执行一次扫描刷新；刷新期间显示进度且不阻塞浏览。

#### Scenario: 索引已存在

- **WHEN** `~/.manage-skills/index.json` 存在
- **THEN** 应用先展示索引内容，再后台刷新并更新差异

#### Scenario: 首次启动

- **WHEN** 索引不存在
- **THEN** 应用显示扫描进度，完成后展示资源总览

### Requirement: 路径授权

系统 SHALL 仅访问已探测的 agent 目录与用户经系统文件选择器显式授权的扫描根；未授权路径 MUST NOT 被读取。

#### Scenario: 添加自定义扫描根

- **WHEN** 用户在设置中通过文件选择器添加一个目录
- **THEN** 该目录被记录到配置并参与扫描

#### Scenario: 未授权路径

- **WHEN** 应用尝试读取一个既非内置目录也未经授权的路径
- **THEN** 读取被拒绝，界面提示需要先在设置中授权

### Requirement: WSL 实例探测

系统 SHALL 自动探测 `\\wsl$\<distro>\home\<user>\...` 下的已知 agent 目录，并作为独立实例展示；不可达时标记状态而非报错。

#### Scenario: 探测到 WSL 实例

- **WHEN** 本机存在运行中的 WSL 发行版且其中包含 `~/.claude/skills` 等目录
- **THEN** 该目录作为独立实例出现在来源列表，标注为 WSL 来源

#### Scenario: WSL 发行版未运行

- **WHEN** 某个 WSL 发行版当前未启动导致路径不可读
- **THEN** 该实例标记为不可达，其他实例扫描继续

### Requirement: IO 边界

系统 SHALL 通过受控命令层访问文件系统，界面层 MUST NOT 直接执行文件读写。

#### Scenario: 读取技能文件

- **WHEN** 界面需要展示某个技能详情
- **THEN** 通过统一命令层读取，返回内容与元数据

#### Scenario: 越权访问

- **WHEN** 界面请求访问不在授权范围内的路径
- **THEN** 命令层拒绝并返回明确错误

### Requirement: Windows 路径规整与防穿越

系统 SHALL 在路径白名单校验前剥离 Windows `\\?\` 扩展前缀并执行词法规整，拦截包含 `..` 穿越段的未授权路径，确保通过 `allow_root` 授权的目录在 Windows 上可正常匹配。

#### Scenario: Windows 授权目录可正常读取

- **WHEN** 用户在 Windows 上通过 `allow_root` 授权 `D:\my-skills` 并读取 `D:\my-skills\demo\SKILL.md`
- **THEN** 白名单校验通过，不因 `\\?\` 前缀差异被错误拒绝

#### Scenario: 拦截路径穿越

- **WHEN** 请求读取 `C:\Users\dev\.cursor\..\..\Windows\win.ini`
- **THEN** 词法规整后判定不在白名单内并拒绝访问

### Requirement: 后端读写分轨硬限制

系统 MUST 对所有写/删命令（`write_text_file_atomic`、`copy_file`、`remove_file`）施加比读命令更严格的写入白名单：目标路径 MUST 位于 `~/.manage-skills/` 内，或目标文件名 MUST 为 `SKILL.md` 且其解析后真实路径位于已授权根内（禁止跟随 symlink 越界写入）。

#### Scenario: 拒绝写入非技能文件

- **WHEN** 前端尝试调用写命令修改已授权 Agent 目录下的非 `SKILL.md` 文件（例如 `settings.json`）
- **THEN** Rust 后端直接拒绝并返回权限错误

### Requirement: WSL 白名单收紧

系统 SHALL 将 `\\wsl$` 的默认白名单收紧至各发行版下的 Agent 目录（如 `/home/*/.{claude,cursor,codex,hermes}` 与 `/root/.{claude,cursor,codex,hermes}`），不再放行整个 WSL 根文件系统。

#### Scenario: 拒绝读取 WSL 系统目录

- **WHEN** 请求读取 `\\wsl$\Ubuntu\etc\passwd`
- **THEN** 后端拒绝访问

### Requirement: 原子写入并发安全

系统 SHALL 为 `write_text_file_atomic` 生成唯一临时文件名（包含进程 ID 与原子递增序号），避免同进程并发写入同一目标路径时临时文件互相覆盖。

#### Scenario: 并发原子写入不冲突

- **WHEN** 同一进程并发写入同一目标文件
- **THEN** 每次写入使用独立临时文件名并原子重命名，不产生临时文件残留或覆盖报错

### Requirement: 到期拉取调度

系统 SHALL 在应用启动时检查源拉取时间，并在运行期间至少每小时复查一次；到期源在后台执行拉取，MUST NOT 阻塞界面加载与浏览。

#### Scenario: 启动时执行到期拉取

- **WHEN** 应用启动且存在距上次成功拉取超过 24 小时的源
- **THEN** 后台开始拉取并展示进度，用户可继续浏览已有索引

#### Scenario: 应用关闭期间不拉取

- **WHEN** 应用进程已退出
- **THEN** 不发生任何自动拉取，下次启动时再按到期规则检查

### Requirement: 受控 git 与目录操作命令

系统 SHALL 通过后端受控命令执行源仓库的 clone 与 `git pull --ff-only`，命令参数固定、不得拼接 shell；路径 MUST 位于 `~/.manage-skills/` 内，越界请求被拒绝。

#### Scenario: 允许的源拉取

- **WHEN** 后端收到对 `~/.manage-skills/cache/sources/<id>/` 的拉取请求
- **THEN** 命令以固定参数执行 `git pull --ff-only`，返回成功或具体错误

#### Scenario: 越界 git 请求

- **WHEN** 请求对 `~/.manage-skills/` 之外的目录执行 git 命令
- **THEN** 后端拒绝并返回权限错误

#### Scenario: 复制技能目录

- **WHEN** 提升操作需要把技能目录复制到目标仓库本地 clone
- **THEN** 后端按目录递归复制文件，拒绝复制到 `~/.manage-skills/` 之外的目标路径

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
