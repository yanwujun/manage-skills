## ADDED Requirements

### Requirement: sync 命令统一解析 hub

系统 SHALL 让 `sync --hub` 与 `diff --hub` 复用同一 hub 解析逻辑：支持远程 URL 拉取到隔离缓存与本地路径直接访问，并复用地址校验；帮助文本与实现支持形式一致。

#### Scenario: sync 使用远程 hub
- **WHEN** 用户执行 `manage-skills sync --hub <远程URL> --dry-run`
- **THEN** 命令先解析/拉取该远程 hub 缓存，再生成同步计划，不把 URL 当成本地路径

#### Scenario: sync 使用本地 hub
- **WHEN** 用户执行 `manage-skills sync --hub ./hub`
- **THEN** 直接读取该本地目录并生成计划

### Requirement: 同步计划目标哈希必填

同步计划 schema 与解析 MUST 要求每个同步条目显式包含 `targetHash` 字段：创建类条目（`action: create`）MUST 为 `null`，更新/冲突/跳过条目（目标已存在）MUST 为合法 SHA-256 十六进制字符串；字段缺失或类型不符的计划 MUST 被拒绝，不得进入执行阶段。生成器 SHALL 始终写出该字段。

#### Scenario: 拒绝缺失 targetHash 的旧计划
- **WHEN** 输入计划缺少某条目的 `targetHash`
- **THEN** 计划解析失败并返回明确错误，不执行任何写入

#### Scenario: 生成计划包含目标哈希
- **WHEN** core 生成同步计划
- **THEN** 创建类条目 `targetHash` 为 `null`，目标已存在的条目包含计算得到的哈希

#### Scenario: 更新条目 targetHash 非法
- **WHEN** 计划中 `action: update` 的条目 `targetHash` 为 `null` 或非十六进制字符串
- **THEN** 计划校验失败并拒绝执行

### Requirement: 同步命令文档与实现一致

同步相关文档 SHALL 使用当前 CLI 实际存在的命令与参数，MUST NOT 记载不存在的删除子命令；路径示例 MUST 使用平台无关表达或明确说明 Windows/POSIX 对应目录，不得以 `~/` 作为唯一示例。

#### Scenario: 文档不出现不存在的 prune 删除说明
- **WHEN** 检查 `docs/sync.md` 中关于备份清理的说明
- **THEN** 只引用实际存在的 `backup prune` 命令

#### Scenario: 路径示例跨平台
- **WHEN** 检查同步文档示例中的 manage 目录表达
- **THEN** 示例使用 `<manage-dir>` 或等价说明，而非仅写 `~/...`
