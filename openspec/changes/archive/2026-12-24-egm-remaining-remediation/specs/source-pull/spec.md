## ADDED Requirements

### Requirement: 显式来源标识安全

系统 SHALL 在生成来源标识时拒绝 `.`、`..` 以及仅由点号组成的显式 id；其余显式 id 按既有规则规整为 `[A-Za-z0-9._-]` 并去除首尾连字符，规整后为空时回退到 URL 派生标识。来源目录 MUST 始终位于来源缓存根之下。

#### Scenario: 拒绝点号目录穿越
- **WHEN** 调用 `sourceIdFor` 传入显式 id `..`、`.` 或 `...`
- **THEN** 不返回该显式 id，回退到 `仓库名slug-哈希` 形式

#### Scenario: 普通显式 id 保持可用
- **WHEN** 传入显式 id `team/skills`
- **THEN** 返回规整后的 `team-skills`

### Requirement: 来源 CLI JSON 输出

系统 SHALL 在 `source` 命令带 `--json` 时只向标准输出打印合法 JSON；列表、状态与错误结构必须可被 `JSON.parse` 解析，进度或提示信息不得混入标准输出。

#### Scenario: source 列表 JSON
- **WHEN** 用户执行 `manage-skills source --json`
- **THEN** 标准输出为 JSON 数组或对象，不包含日志文本

#### Scenario: source JSON 模式错误
- **WHEN** JSON 模式下发生可预期错误
- **THEN** 标准输出仍为合法 JSON 错误结构，退出码非零

### Requirement: 来源扫描文件大小上限

系统 SHALL 在读取来源技能 `SKILL.md` 与 `LICENSE` 前检查文件大小；超过配置 `maxFileBytes` 时 MUST NOT 整文件读入，并将该来源技能标记为错误/跳过，继续扫描其余技能。

#### Scenario: 超大 SKILL.md
- **WHEN** 来源仓库某技能的 `SKILL.md` 大于 `maxFileBytes`
- **THEN** 该技能记录明确错误且不读取完整内容，其他技能正常扫描

#### Scenario: 超大 LICENSE
- **WHEN** 技能 `LICENSE` 大于 `maxFileBytes`
- **THEN** 按大小上限错误处理，不因读取大文件阻塞或溢出
