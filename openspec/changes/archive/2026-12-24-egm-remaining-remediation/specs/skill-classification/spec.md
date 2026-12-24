## ADDED Requirements

### Requirement: 分类预演只读

`classify --dry-run` MUST NOT 写入分类 sidecar、索引或任何源文件；预演结果仅输出将发生的分类变更。只有非 dry-run 执行才允许持久化分类。

#### Scenario: dry-run 不落盘
- **WHEN** 用户对带有分类参数的技能执行 `classify --dry-run`
- **THEN** 分类索引与目标技能文件内容均保持不变，标准输出展示预计变更

#### Scenario: 正式执行写入分类
- **WHEN** 用户不带 `--dry-run` 执行分类
- **THEN** 按既有格式写入分类 sidecar 并更新索引
