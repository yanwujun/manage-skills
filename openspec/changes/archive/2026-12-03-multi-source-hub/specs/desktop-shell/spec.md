# Spec Delta

## ADDED Requirements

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