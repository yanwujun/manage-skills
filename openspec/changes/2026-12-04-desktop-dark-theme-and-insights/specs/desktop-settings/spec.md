# Spec Delta

## ADDED Requirements

### Requirement: 外观主题

系统 SHALL 提供「跟随系统 / 浅色 / 深色」三档主题偏好，并在设置页「外观」与侧栏底部提供切换入口；偏好 SHALL 持久化并在下次启动首帧生效。

#### Scenario: 切换主题

- **WHEN** 用户选择「深色」
- **THEN** 界面立即切换为深色配色，且下次启动保持深色

#### Scenario: 跟随系统

- **WHEN** 用户选择「跟随系统」且操作系统切换深色/浅色
- **THEN** 界面实时跟随系统变化，无需重启

#### Scenario: 首帧不闪烁

- **WHEN** 应用启动且用户偏好为深色
- **THEN** 页面在首帧即为深色背景，不出现浅色闪烁

#### Scenario: 深色对比度

- **WHEN** 界面处于深色主题
- **THEN** 状态色与差异高亮使用深色专用取值，文本与背景保持可读对比度

## MODIFIED Requirements

### Requirement: 桌面端设置页展示与管理

系统 SHALL 在设置页新增「外观」区块，展示当前主题偏好与生效模式，其余设置项保持不变。