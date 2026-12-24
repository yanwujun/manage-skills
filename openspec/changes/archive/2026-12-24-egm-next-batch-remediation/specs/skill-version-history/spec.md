# Spec Delta

## ADDED Requirements

### Requirement: 评测结果快照引用保护

系统 SHALL 在清理历史回收快照时按真实评测结果结构读取 `from.hash` 与 `to.hash`，并兼容旧版顶层 `fromHash` / `toHash`；被任一评测结果引用的快照 MUST 保留。评测结果目录存在不可读文件、损坏 JSON、非对象结构或遍历超限时，系统 MUST 保守跳过全部快照回收并在结果中报告不可读文件。

#### Scenario: 真实评测结果引用保留快照

- **WHEN** 评测结果 JSON 为 `{ from: { hash: "h1" }, to: { hash: "h2" } }` 且待清理历史引用了这些 hash
- **THEN** 清理移除目标历史条目，但不删除 `h1` 与 `h2` 快照

#### Scenario: 损坏评测文件时保守保留

- **WHEN** 评测结果目录中存在无法解析的 JSON 文件
- **THEN** 清理仍移除目标历史条目，但不删除任何快照，并报告跳过快照回收及不可读文件路径
