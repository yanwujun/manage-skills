## ADDED Requirements

### Requirement: 远程 hub 缓存地址校验与隔离

系统 SHALL 对远程 hub 地址执行与来源仓库一致的 URL 校验；远程 hub 缓存 MUST 按归一化 URL 分配独立子目录，不得所有远程 hub 复用同一缓存路径。本地 hub 路径保持直接只读访问语义，不进入远程缓存目录。

#### Scenario: 不同远程 hub 互不覆盖
- **WHEN** 用户先后对比两个不同 URL 的远程 hub
- **THEN** 两者缓存分别落在由归一化 URL 派生的不同目录，互不覆盖

#### Scenario: 拒绝非法远程 hub 地址
- **WHEN** 传入 `--hub` 非法协议、含控制字符或选项注入形式的地址
- **THEN** 在拉取前拒绝并返回明确错误

#### Scenario: 本地 hub 不变
- **WHEN** 传入本地目录作为 hub
- **THEN** 直接读取该目录，不写入远程缓存目录

### Requirement: hub 对比不跟随符号链接

系统 SHALL 在 hub 布局识别、技能目录枚举与 `SKILL.md` 读取时使用不跟随符号链接的元数据；符号链接或目录联接项 MUST 不作为有效 hub 技能读取，链接目标内容不得进入差异结果。

#### Scenario: hub 技能目录为符号链接
- **WHEN** hub 根下某技能目录是指向 hub 外目录的符号链接
- **THEN** 该技能不进入有效技能列表，链接目标不被读取

#### Scenario: hub SKILL.md 为符号链接
- **WHEN** 技能目录内 `SKILL.md` 是指向 hub 外的符号链接
- **THEN** 该技能按无效或跳过处理，差异报告不包含链接目标内容

#### Scenario: 普通文件正常对比
- **WHEN** hub 内技能目录与 `SKILL.md` 为普通文件
- **THEN** 正常产出一致、漂移、仅 hub、仅 spoke 分类结果
