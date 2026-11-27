# Spec Delta

## Purpose

加固 Tauri 后端的路径白名单校验、WSL 权限边界、读写分轨硬限制以及原子写入并发安全性。

## ADDED Requirements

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
