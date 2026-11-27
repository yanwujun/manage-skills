# desktop-settings Specification

## Purpose
为桌面端提供统一的设置管理界面，支持已授权扫描根持久化管理、默认相似度阈值配置、已忽略相似对管理以及运行时元信息展示。

## Requirements

### Requirement: 桌面端设置页展示与管理

系统 SHALL 提供独立的「设置」视图（而非回落到只读占位页），展示 `~/.manage-skills/` 数据目录路径、应用版本号、已授权扫描根列表、默认相似度展示阈值与已忽略相似对列表。

#### Scenario: 进入设置页

- **WHEN** 用户点击侧边栏「系统 → 设置」
- **THEN** 界面渲染设置视图，展示数据目录、版本号与配置项，不显示「仅供查看，不支持同步或编辑」占位文案

### Requirement: 扫描根白名单持久化与移除

系统 SHALL 将用户通过「添加扫描根」授权的目录持久化到 `~/.manage-skills/desktop-settings.json`，应用重启后自动恢复授权，并允许用户在设置页移除不再需要的扫描根。

#### Scenario: 重启后保留授权

- **WHEN** 用户添加一个自定义扫描根并重启桌面端
- **THEN** 该扫描根仍出现在设置页且后端允许读取其下文件

#### Scenario: 移除已授权扫描根

- **WHEN** 用户在设置页移除某个自定义扫描根
- **THEN** 该路径立即从内存白名单与 `desktop-settings.json` 中移除，后续读取请求被拒绝

### Requirement: 忽略对与阈值双端共享持久化

系统 SHALL 将 `ignoredPairs` 与 `similarityThreshold` 持久化到 `core` 管理的统一配置文件中，使桌面端与 CLI `audit` 共同读写同一份配置。

#### Scenario: 桌面端忽略对同步生效于 CLI

- **WHEN** 用户在桌面端将某对相似技能标记为「不是重复」并重启应用或运行 CLI `audit`
- **THEN** 该忽略规则在桌面端与 CLI 均保持生效，且可在设置页查看并撤销
