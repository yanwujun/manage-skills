## ADDED Requirements

### Requirement: 目录复制路径与暂存约束

桌面端 `copy_dir` MUST 先完成读授权、目标克隆授权与路径包含关系校验，再创建任何目录或暂存目录；目标等于来源或位于来源子树内时 MUST 拒绝；暂存目录只能在已校验收的目标父目录内创建，并在失败路径清理。授权失败时 MUST NOT 在 `$HOME` 或 `~/.manage-skills` 下遗留新建目录。

#### Scenario: 目标位于来源子树内
- **WHEN** 请求把目录复制到其自身的子目录
- **THEN** 命令在创建目录前拒绝并返回包含关系错误

#### Scenario: 目标越界
- **WHEN** 请求把目录复制到非目标克隆允许根
- **THEN** 授权拒绝且磁盘不产生新目录或临时目录

#### Scenario: 正常提升复制
- **WHEN** 来源与目标合法且不重叠
- **THEN** 暂存目录在目标父目录内创建，完成后原子替换，失败时清理暂存并恢复备份

### Requirement: 凭据写入与 FFI 空值安全

`embedding_key_set` MUST 拒绝空字符串及仅空白 key；读取系统凭据时 MUST 在长度为 0 或指针为空时返回空结果，不得用空指针构造切片。

#### Scenario: 拒绝空 embedding key
- **WHEN** 渲染层调用 `embedding_key_set` 传入空串或空白
- **THEN** 命令返回校验错误且不修改系统凭据

#### Scenario: 系统无凭据或空 blob
- **WHEN** 系统凭据条目不存在或 blob 长度为 0
- **THEN** 读取返回 `None`/空结果，不触发未定义行为

### Requirement: Tauri 权限与 CSP 最小化

桌面 capability MUST 按实际调用面声明最小权限，不得继续使用未审计的宽泛默认集合；生产 CSP 的 `connect-src` MUST NOT 包含任意 `https:`，只允许自身资源、Tauri IPC 与本机回环地址（含既定 IPv6 回环例外）。若将来需要访问远程服务，SHALL 通过受控 Rust 命令通道而非放宽渲染层 CSP。

#### Scenario: capability 仅含必需权限
- **WHEN** 审计 `capabilities/default.json`
- **THEN** 每项权限均对应代码实际调用的插件/核心能力，未使用的默认权限被移除

#### Scenario: CSP 拒绝任意远程连接
- **WHEN** 渲染层尝试直接连接未列出的任意外部 HTTPS 地址
- **THEN** CSP 阻止该连接；自身与本地 IPC/回环请求正常工作

### Requirement: 桌面文件读取大小上限

桌面 `read_text_file` 及扫描阶段读取技能文件 MUST 在读取前检查文件大小并执行统一上限；超过上限时返回明确错误或跳过该文件，不得将超大文件整体读入内存。文档中描述的上限口径 MUST 与实现一致。

#### Scenario: 读取超大文本文件
- **WHEN** 渲染层调用 `read_text_file` 读取超过上限的文件
- **THEN** 返回明确的大小超限错误，不返回截断内容或整文件内容

#### Scenario: 扫描遇到超大技能文件
- **WHEN** 扫描目录内存在超过上限的 `SKILL.md` 或其他文本文件
- **THEN** 该项按上限规则标记错误/跳过，其余技能正常完成扫描

### Requirement: hub 目录与译文文件原生授权

桌面端 hub 目录授权与译文文件授权 MUST 由 Rust 原生文件选择器命令完成，渲染层不得直接传入任意路径获取授权；命令 SHALL 校验 canonical 真实路径并将授权目录/文件写入受控状态，界面通过选择器结果刷新授权。

#### Scenario: 用户选择 hub 目录
- **WHEN** 用户在设置页点击授权 hub 目录并完成系统选择器
- **THEN** Rust 校验路径后记录授权，hub 对比可读取该目录，渲染层无法通过伪造路径字符串绕过选择器授权

#### Scenario: 用户选择译文文件
- **WHEN** 用户通过系统选择器授权译文文件
- **THEN** 仅该文件或其授权范围可被译文导入/导出访问，拒绝任意路径授权请求

### Requirement: 桌面与同步文档口径一致

桌面与同步文档 SHALL 完整说明渲染层写边界、译文导入/导出授权、hub 授权流程与文件读取截断上限；README 中的测试数量、测试文件数与桌面版本号 MUST 与当前代码一致，不得继续声称「完整原文/不截断」。

#### Scenario: 文档覆盖授权边界
- **WHEN** 阅读 `docs/desktop.md`
- **THEN** 可查到译文导入/导出、hub 目录与扫描根的授权方式及写白名单边界

#### Scenario: 文档数字与版本同步
- **WHEN** 检查 README 与 `tauri.conf.json`
- **THEN** 测试统计、桌面版本号与截断口径一致，无过时矛盾描述
