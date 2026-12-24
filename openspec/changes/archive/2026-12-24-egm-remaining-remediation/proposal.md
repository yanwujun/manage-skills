# 提案：EGM 剩余问题整改（F-19 ~ F-44）

## Why

EGM 评审剩余 21 项 P2 问题尚未闭环，另发现桌面端 hub 目录与译文文件授权仍接受渲染层任意路径。虽然不阻塞主流程，但存在行为不一致、安全边界不完整与文档口径漂移：

- CLI/核心行为不一致：`sync --hub` 未按 URL 解析缓存、`source --json` 无输出、`classify --dry-run` 仍写索引、`eval --json` 混入进度文本、远程 hub 缓存固定同一目录。
- 安全与健壮性缺口：显式 source id 可含 `.`/`..`；hub 对比跟随符号链接；同步计划 `targetHash` 可省略；来源读取不限制 SKILL.md/LICENSE 大小；同步备份名精确到秒可碰撞；桌面 `copy_dir` 可把目标放进来源子树并在授权前建目录；embedding key 空串与空 blob 指针不安全；桌面读文件无大小上限；Tauri 权限与 CSP 过宽；hub/译文授权可由渲染层传任意路径。
- 稳定性与体验：vitest 无默认超时导致真实子进程用例并发偶发超时；主题洞察缓存命中不恢复失败提示。
- 文档与 CI：同步文档仍有过时命令与路径示例；桌面文档漏写译文/hub 授权、截断口径与代码矛盾；README 测试数量与桌面版本过期；GitHub Actions 未固定 SHA、权限过宽、未编译主程序。

## What Changes

- **F-19 远程 hub 缓存隔离**：远程 hub 按 URL 归一分目录缓存并校验地址；本地路径保持原语义。
- **F-20 `sync --hub` 统一解析**：CLI sync 走与 diff 相同的 hub 解析逻辑，支持远程 URL 与本地路径，帮助文本与实现一致。
- **F-21 `eval --json` 纯 JSON**：JSON 模式下进度/临时目录等提示改走 stderr，stdout 仅输出可解析结果。
- **F-22 `classify --dry-run` 只读**：预演不写分类 sidecar/索引，输出预期变更。
- **F-23 `source --json` 生效**：来源列表与状态命令在 JSON 模式输出结构化 JSON。
- **F-24 测试超时稳定**：vitest 配置默认超时，真实子进程 runner 用例使用足够且显式的超时预算。
- **F-25 显式 source id 安全**：拒绝 `.`/`..` 或仅点号组成的 id，继续规整非法字符。
- **F-26 hub 对比不跟随符号链接**：hub 目录与 `SKILL.md` 使用 `lstat` 语义，链接项按无效/跳过处理，不读取链接目标。
- **F-27 `targetHash` 必填**：同步计划 schema 与解析强制要求 `targetHash`；执行器在缺失时失败关闭，不静默跳过写前复核。
- **F-29 来源文件大小上限**：读取 `SKILL.md` 与 `LICENSE` 前检查 `maxFileBytes`，超限标记错误并跳过，不整文件读入。
- **F-30 备份名防碰撞**：同一秒内重复同步生成不覆盖既有备份的唯一目录名。
- **F-31/F-32 同步文档对齐**：文档示例改用平台无关路径与现有 CLI 命令，删除不存在的删除命令说明。
- **F-37 `copy_dir` 路径与暂存约束**：授权与包含关系校验先于任何建目录；拒绝目标等于/位于来源子树内；暂存目录仅在已授权父目录内创建并在失败时清理。
- **F-38 embedding key 安全**：`embedding_key_set` 拒绝空/空白 key；FFI 空 blob 不构造空切片指针。
- **F-39 Tauri 权限与 CSP 收紧**：capability 按实际调用面列最小权限；CSP 移除任意 `https:`，仅保留自身、IPC 与本机例外地址。
- **F-40 桌面读取大小上限**：`read_text_file` 与桌面扫描读取执行统一大小上限，超限返回明确错误而非整文件加载。
- **补充 grant 收紧**：`grant_hub_dir` 与 `grant_translation_file` 改为 Rust 原生选择器命令，不再接受渲染层任意路径；保留真实路径校验与授权刷新。
- **F-41/F-42 文档校准**：桌面文档补齐译文导入/导出与 hub 授权边界；修正 2MB 截断口径、测试数量与桌面版本号。
- **F-43 主题洞察错误态恢复**：缓存命中时同时恢复 `failed` 错误信息；重新计算或成功时清除。
- **F-44 CI/发布供应链加固**：Actions 固定到完整 SHA；工作流使用最小 `permissions`；CI 增加桌面主程序编译/检查。

## Capabilities

涉及能力：`source-pull`、`hub-diff-report`、`sync-plan`、`sync-execution`、`skill-eval`、`skill-classification`、`desktop-shell`、`topic-insights`，并新增 `ci-pipeline`。

## Impact

- 影响 core 的来源/ hub 对比/同步执行/分类/主题洞察模块，CLI sync/source/classify/eval 命令，桌面 Rust 命令与 Tauri 配置、桌面 API/设置/洞察视图，测试配置与 GitHub Actions，README 与 `docs/`。
- 不改变现有磁盘数据格式（备份名仅在碰撞时追加后缀）；不新增运行时外部依赖。
- 桌面安全收紧后，远程 embedding 若需由渲染层访问将不再依赖任意 `https:`，应通过 Rust 命令通道；当前桌面功能不受影响。
- CLI `file://` 等既有来源能力保持不变。
