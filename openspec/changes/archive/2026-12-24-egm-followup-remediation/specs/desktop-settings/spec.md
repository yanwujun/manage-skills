## ADDED Requirements

### Requirement: 扫描根经原生对话框授权

设置页添加扫描根 SHALL 调用 Rust 原生目录选择对话框命令，由后端同时持久化桌面授权配置与共享 `config.json.scanRoots`；取消选择 MUST 不修改任何配置；通用文件写入 IPC MUST NOT 允许修改 `scanRoots`；移除扫描根 SHALL 同步更新两处配置并刷新会话授权。

#### Scenario: 添加扫描根
- **WHEN** 用户在设置页点击添加并通过原生对话框选择 `D:\my-skills`
- **THEN** 该目录写入 `desktop-settings.json` 与 `config.json.scanRoots`，会话立即允许读取

#### Scenario: 取消选择
- **WHEN** 用户在原生对话框点击取消
- **THEN** 配置文件保持不变，界面不提示错误

#### Scenario: 通用写篡改扫描根
- **WHEN** 渲染层通过通用原子写改写 `config.json` 中的 `scanRoots`
- **THEN** Rust 后端拒绝写入，其它配置字段保存不受影响
