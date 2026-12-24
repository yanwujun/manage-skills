# 提案：EGM 后续批次整改（F-04/F-06/F-07/F-28/F-33/F-34/F-35/F-36）

## Why

EGM 评审剩余问题中，一批功能闭环与安全边界问题仍影响日常使用与信任边界：

- 桌面端扫描与同步不会写入版本历史，用户无法回溯「改过哪几版」。
- 桌面端同步失败后只能复制 CLI 命令手工恢复，界面没有恢复入口。
- 桌面端 WSL 探测只列出发行版名称，不把发行版内的 Agent 目录纳入发现与扫描。
- 语义相近分组缺少并排对比与「保留并加入队列」，与词法分组体验不一致。
- Rust 读授权只做词法校验，符号链接/目录联接可绕过授权范围。
- 桌面 IPC 写权限明显宽于文档承诺，`allow_root` 可由渲染层任意指定目录。
- 远程 embedding 端点用子串判断本机地址，且保存修改端点后不重新确认。
- git URL 与 revision 校验过宽，桌面端允许 `file://` 与任意协议，CLI 参数可被选项注入。

## What Changes

- **F-04 版本历史**：桌面端扫描与同步后按 core 既有历史模型写入 `history.jsonl` 与 `blobs/`；同步必须写 `cause: sync`，失败不阻断主流程。
- **F-06 备份恢复**：桌面端提供备份 manifest 读取、全量/单技能恢复与恢复结果查看；复用 core `restoreBackup`、pre-restore 备份与路径校验，并补齐桌面 FS `lstat`。
- **F-07 WSL 实例探测**：Rust 返回每个发行版的可达状态与 home 目录（`/home/*`、`/root`），core 发现层按 WSL 实例注入这些 home，桌面扫描使用同一批实例。
- **F-28 语义组补齐**：语义相近分组支持并排对比、成员详情、保留并加入队列/待归档，并参与标签过滤与顶部计数。
- **F-33 读授权真实路径校验**：Rust 先词法校验再解析真实路径二次校验，补充 `read_files` 父目录别名；`.claude.json` 与译文授权拒绝链接越界。
- **F-34 IPC 写权限收紧**：`~/.manage-skills` 内文件写入按已知白名单收敛；`create_dir`/`remove_dir` 限定已知目录；扫描根增删改由 Rust 原生对话框命令完成；更新文档口径与实现一致。
- **F-35 远程 embedding 判定**：新增纯策略解析 URL，本机例外严格匹配 `http` + `localhost`/`127.0.0.1`/`::1`；远程端点变更时重新确认，规范化后相同端点不重复确认。
- **F-36 git URL/rev 校验**：core 共享 `isValidGitUrl`（可配置是否允许 `file://`）与 `isSafeGitRevision`；Rust 新增 `git_policy`、限制 `GIT_ALLOW_PROTOCOL`；CLI 与桌面在启动 git 前拒绝非法 URL/rev，并加 `--` 分隔。

## Capabilities

涉及能力：`skill-version-history`、`backup-management`、`agent-discovery`、`desktop-shell`、`desktop-settings`、`similarity-review`、`embedding-provider`、`source-pull`、`hub-promotion`、`hub-diff-report`。

## Impact

- 影响 core 发现/历史/存储、Rust 桌面后端、桌面 API 与设置/相似/备份/同步视图、CLI git 适配层与测试、相关文档。
- 不引入新外部依赖；不修改数据格式版本，仅按现有格式读写。
- 现有 CLI `file://` 场景保持可用；桌面端明确拒绝 `file://`。
