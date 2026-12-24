## ADDED Requirements

### Requirement: 执行器对缺失目标哈希失败关闭

同步执行器 SHALL 在写前复核中要求每个待写条目显式包含 `targetHash` 字段（缺失即失败，不得跳过复核）。目标已存在时 MUST 要求 `targetHash` 为非空预期哈希并与其比对，不匹配时跳过该条目；创建类条目 `targetHash` 为 `null` 时若目标此时已存在 MUST 跳过或失败，不得直接覆盖。

#### Scenario: 手工篡改计划省略 targetHash
- **WHEN** 执行计划某条目缺失 `targetHash`
- **THEN** 执行在写入任何文件前失败并提示目标哈希缺失

#### Scenario: 目标在计划后出现
- **WHEN** 创建类条目 `targetHash` 为 `null`，但执行时目标文件已存在
- **THEN** 跳过该条目并提示目标在计划后出现，不覆盖现有文件

#### Scenario: 更新目标缺少预期哈希
- **WHEN** 目标已存在但条目 `targetHash` 为空或非法
- **THEN** 条目失败或跳过，不进行备份后写入

#### Scenario: 合法计划正常执行
- **WHEN** 所有条目均带合法 `targetHash` 且复核一致
- **THEN** 按既有流程备份并原子写入

### Requirement: 同步备份目录名唯一

系统 SHALL 保证同一次会话内即使两次同步发生在同一秒，也不会复用或覆盖既有备份目录；默认时间戳命名冲突时 MUST 追加确定性唯一后缀并在备份清单中记录实际使用的目录名。

#### Scenario: 同一秒连续两次同步
- **WHEN** 以固定 `now` 在同一秒连续执行两次会创建备份的同步
- **THEN** 第二次使用不同备份目录名，第一次备份内容保持完整

#### Scenario: 默认时间戳仍可读
- **WHEN** 首次同步无冲突
- **THEN** 备份目录名仍保持既有的时间戳格式，兼容恢复入口识别
