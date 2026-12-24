# Spec Delta

## ADDED Requirements

### Requirement: 桌面同步队列携带路径根并执行兜底

桌面同步队列 SHALL 为每条条目携带来源技能根目录与目标技能根目录；执行同步时 MUST 校验来源与目标分别位于对应根目录内，并再次拒绝只读来源、未审、stale 记录以及符号链接目标。

#### Scenario: 队列条目携带根目录

- **WHEN** 桌面端生成同名冲突更新或改名副本归档条目
- **THEN** 条目包含 `sourceRoot` 与 `targetRoot`，执行器据此校验路径归属

#### Scenario: 队列被篡改为越界路径

- **WHEN** 队列条目的目标路径不在 `targetRoot` 内或指向只读源缓存
- **THEN** 该条目执行失败且不写入任何文件
