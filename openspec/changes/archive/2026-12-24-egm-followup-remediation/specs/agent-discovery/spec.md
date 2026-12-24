## ADDED Requirements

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
