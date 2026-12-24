## ADDED Requirements

### Requirement: 桌面端扫描与同步写入版本历史

桌面端 SHALL 在扫描刷新索引后按 core 历史模型记录 `cause: scan` 的版本历史，并在同步执行完成后、刷新索引前为 `created`/`updated` 结果记录 `cause: sync` 的历史；相同内容 MUST 不产生重复条目；历史写入失败 MUST NOT 中断扫描或同步主流程。

#### Scenario: 首次扫描写入历史
- **WHEN** 桌面端首次扫描到技能并刷新索引
- **THEN** `history.jsonl` 与 `blobs/<hash>.md` 写入对应条目，原因记为扫描

#### Scenario: 同步完成记录同步原因
- **WHEN** 桌面端同步队列产生 `created` 或 `updated` 结果
- **THEN** 对应目标路径写入 `cause: sync` 的历史条目，且随后的索引刷新不重复写入相同内容

#### Scenario: 历史写入失败不阻断
- **WHEN** 历史文件或快照目录写入失败
- **THEN** 扫描或同步返回正常结果并附带警告，不丢失索引或同步结果
