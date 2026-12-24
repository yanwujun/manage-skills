# Spec Delta

## ADDED Requirements

### Requirement: 源缓存目录只读保护

桌面端路径策略 SHALL 将 `~/.manage-skills/cache/sources` 及其真实路径别名标记为只读：普通文件写入与删除 MUST 被拒绝；源仓库拉取/克隆专用授权仍可创建目录并写入缓存。

#### Scenario: 普通写入源缓存被拒绝

- **WHEN** 任意写文件、复制文件或删除文件命令的目标位于 `~/.manage-skills/cache/sources` 下
- **THEN** 后端返回未授权错误且不修改源缓存内容
