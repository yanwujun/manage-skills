# agent-discovery Specification

## Purpose
发现本机所有 agent 实例及其技能目录，为上层的扫描、分类、审计与 diff 提供统一的"技能从哪来"的事实来源。

## Requirements

### Requirement: 内置目录发现

系统 SHALL 根据内置目录表探测 Claude Code、Cursor、Codex、Hermes 四类 agent 的全局与项目级技能目录，并将每个存在的目录视为一个独立 agent 实例。

#### Scenario: 探测到多个 agent 实例

- **WHEN** 本机同时存在 `~/.claude/skills`、`~/.cursor/skills`、`~/.codex/skills` 与 `~/.hermes/skills`
- **THEN** 四个目录各自作为独立实例纳入扫描范围，并携带所属 agent 标识

#### Scenario: agent 目录不存在

- **WHEN** 某 agent 的目录在本机不存在
- **THEN** 系统跳过该实例，不报错、不中断其他实例的扫描

#### Scenario: Cursor rules 不计入技能

- **WHEN** Cursor 项目级存在 `.cursor/rules/*.mdc`
- **THEN** 系统识别其存在，但不将其计入技能数量与技能报告

### Requirement: 跨操作系统路径解析

系统 SHALL 在 Windows、macOS、Linux 本机解析各 agent 的用户主目录路径，并在 WSL 环境自动桥接 Windows 侧目录。

#### Scenario: WSL 桥接 Windows 侧实例

- **WHEN** 系统运行于 WSL 且探测到 `/mnt/c/Users/<user>/.claude` 等 Windows 侧目录
- **THEN** 该目录作为独立实例纳入扫描，并标记 `os: windows-wsl-bridge`

#### Scenario: 本机原生路径

- **WHEN** 系统运行于 Windows、macOS 或 Linux 本机
- **THEN** 使用当前用户主目录解析各 agent 路径

### Requirement: 用户配置覆盖

系统 SHALL 允许用户通过 `~/.manage-skills/config.json` 增加或移除扫描根、配置排除规则，且用户配置优先于内置目录表；桌面端与 CLI MUST 按同一规则解析这些扫描根。

#### Scenario: 用户新增扫描根

- **WHEN** config.json 声明了一个额外的技能目录
- **THEN** 该目录参与扫描，并在报告中标注来源为「用户配置」

#### Scenario: 配置的路径不存在

- **WHEN** config.json 声明的某个扫描根不存在
- **THEN** 系统输出警告并继续扫描其余目录，不中断

#### Scenario: 桌面端应用配置扫描根

- **WHEN** config.json 声明了 `~/.agents/skills` 且用户执行桌面端扫描
- **THEN** 该目录下的技能进入桌面端索引，与 CLI `scan` 的结果一致

#### Scenario: 共享目录只扫描一次

- **WHEN** `~/.agents/skills` 同时被内置项目级发现与 config.json 扫描根命中
- **THEN** 系统按真实路径去重，不产生重复记录

### Requirement: 扫描根真实路径去重

系统 SHALL 在合并内置实例与用户扫描根时解析每个根的真实路径，并按真实路径去重；同一真实目录经链接与直连两种方式出现时 MUST 只产生一个实例。

#### Scenario: 链接根与直连根重复

- **WHEN** config.json 同时声明 `~/.agents/skills` 与一个指向它的符号链接目录
- **THEN** 系统只保留一个实例，技能不重复

#### Scenario: 实例根本身是符号链接

- **WHEN** 某个内置或用户配置的技能根是符号链接
- **THEN** 系统以链接指向的真实目录作为去重键，实例仍保留原始路径供展示

#### Scenario: 真实路径无法解析

- **WHEN** 某个根是不存在的失效链接或解析失败
- **THEN** 系统退回规范化路径参与去重，并跳过其内容，不影响其他根

### Requirement: 运行端扫描一致性

系统 SHALL 让桌面端与 CLI 使用同一套实例解析流程（内置目录、用户扫描根、排除规则与链接去重），对同一份配置产生相同的全局与用户配置实例集合；项目级实例由调用目录决定，不参与一致性比较。

#### Scenario: 同一配置两端结果一致

- **WHEN** 桌面端与 CLI 在同一台机器、同一份 config.json 下执行扫描（不指定项目目录）
- **THEN** 两端索引中的全局与用户配置技能路径集合相同

#### Scenario: 桌面端授权与扫描范围对齐

- **WHEN** 用户在桌面端通过「添加扫描根」授权一个目录
- **THEN** 该目录同时进入共享扫描根配置，后续桌面端与 CLI 扫描均覆盖它

### Requirement: 适配器与引擎解耦

系统 SHALL 将各 agent 的目录约定与格式差异收敛在适配器元数据中，扫描引擎不得硬编码任一 agent 的路径。

#### Scenario: agent 目录约定变更

- **WHEN** 某 agent 修改了技能目录约定
- **THEN** 仅需更新该 agent 的适配器元数据，扫描与审计引擎无需改动

#### Scenario: 未支持的 agent

- **WHEN** 用户请求扫描目前未支持的 agent
- **THEN** 系统明确报告该 agent 未支持，并提示可通过配置覆盖接入

### Requirement: WSL 发行版 home 发现

core 发现层 SHALL 接受调用方注入的 WSL home 目录列表（`PlatformEnv.wslHomes`），为每个 home 下存在的各 agent 全局技能目录生成 `os: wsl` 的独立实例，并与本机实例共用真实路径去重；桌面端 MUST 从 Rust WSL 探测结果注入这些 home，不可达发行版 MUST 不影响其它实例扫描。

#### Scenario: 探测到 WSL home 下的 Agent 目录

- **WHEN** 桌面端探测到可达发行版 `Ubuntu` 的 home 目录且其中存在 `.claude/skills`
- **THEN** 该目录以 WSL 来源的独立实例进入发现结果与扫描范围

#### Scenario: 多个 home 与去重

- **WHEN** 同一发行版存在多个用户 home，或 `\\wsl$` 与 `\\wsl.localhost` 指向同一 home
- **THEN** 重复路径经规范化去重后只产生一个实例

#### Scenario: 不可达发行版

- **WHEN** 某 WSL 发行版未运行或无法读取其 home 列表
- **THEN** 该发行版返回可达状态为 false 且 home 为空，其它实例正常发现
