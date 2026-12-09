# Spec Delta

## MODIFIED Requirements

### Requirement: 扫描根白名单持久化与移除

系统 SHALL 将用户通过「添加扫描根」授权的目录持久化到 `~/.manage-skills/desktop-settings.json`，同时写入共享 `~/.manage-skills/config.json` 的 `scanRoots`，应用重启后自动恢复授权并使该目录参与桌面端与 CLI 扫描；用户移除扫描根时 MUST 同步从两处配置中移除。

#### Scenario: 重启后保留授权

- **WHEN** 用户添加一个自定义扫描根并重启桌面端
- **THEN** 该扫描根仍出现在设置页，后端允许读取其下文件，扫描结果包含该目录下的技能

#### Scenario: 移除已授权扫描根

- **WHEN** 用户在设置页移除某个自定义扫描根
- **THEN** 该路径立即从内存白名单、`desktop-settings.json` 与共享 `scanRoots` 中移除，后续读取请求被拒绝，重新扫描不再收录其技能

#### Scenario: 添加共享技能目录

- **WHEN** 用户在桌面端添加 `~/.agents/skills`
- **THEN** 该目录经授权并被写入共享扫描根，桌面端与 CLI 均能在下次扫描时收录其中的技能

#### Scenario: 扫描根已存在于共享配置

- **WHEN** `config.json` 的 `scanRoots` 已包含用户本次添加的目录
- **THEN** 系统不重复写入，授权与扫描行为保持一致
