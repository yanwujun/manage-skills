# 任务：EGM 剩余问题整改

## 1. CLI 与核心行为

- [x] 1.1 F-19 远程 hub 按归一化 URL 派生独立缓存目录并校验地址，本地路径不走缓存；补 CLI 单测（不同 URL 隔离、非法地址拒绝、本地路径保持）。
- [x] 1.2 F-20 `sync --hub` 改用与 diff 相同的 `resolveHub`，帮助文本改为「本地路径或远程 URL」；补远程/本地/非法地址用例。
- [x] 1.3 F-21 `eval --json` 将进度/预计调用/临时目录等提示移到 stderr，保证 stdout 仅合法 JSON；补 `JSON.parse` 测试。
- [x] 1.4 F-22 `classify --dry-run` 不写 sidecar 与索引，仅输出预计变更；补 dry-run 前后字节对比测试。
- [x] 1.5 F-23 为 `source` 命令实现 `--json` 结构化输出（含错误）与测试，默认输出保持原样。
- [x] 1.6 F-25 `sourceIdFor` 拒绝 `.`/`..`/全点号显式 id 并回退派生；补路径穿越用例。
- [x] 1.7 F-29 来源读取 `SKILL.md`/`LICENSE` 前检查 `maxFileBytes`，超限不整文件读取；补大小上限测试。
- [x] 1.8 F-30 同步备份目录名冲突时追加唯一后缀并记录实际名，保持秒级默认格式兼容；补同秒两次同步测试。

## 2. Hub 对比与同步计划/执行安全

- [x] 2.1 F-26 `hub` 布局识别与 `SKILL.md` 读取改为不跟随符号链接（`lstat` 语义），链接项不进入有效列表/差异结果；补链接用例（平台不支持时明确跳过条件）。
- [x] 2.2 F-27 同步计划 schema/校验/类型要求 `targetHash` 必填（创建类显式 `null`、已存在目标为合法哈希），生成器始终写出；补 schema/生成测试。
- [x] 2.3 F-27 core 与桌面执行器对缺失 `targetHash` 失败关闭，目标出现/哈希不匹配时跳过且不覆盖，不进入备份与写入；补篡改计划测试。

## 3. 测试稳定性与同步文档

- [x] 3.1 F-24 `vitest.config.ts` 设置合理默认 `testTimeout`/`hookTimeout`，`runner.test.ts` 真实子进程用例显式设置大于内部超时的测试超时；连续跑全量测试验证稳定。
- [x] 3.2 F-31/F-32 更新 `docs/sync.md` 等同步文档：路径示例改平台无关说明，删除不存在的 prune 删除命令说明，仅保留实际存在的 `backup prune`；核对帮助文本。
- [x] 3.3 检索文档残留 `~/` 与错误 `prune` 说明并修正。

## 4. 桌面安全边界

- [x] 4.1 F-37 `copy_dir` 先完成授权与路径包含校验再建目录，拒绝目标/来源互相包含，暂存目录仅在目标父目录内创建并全路径清理；补 Rust 单测并验证授权失败无残留目录。
- [x] 4.2 F-38 `embedding_key_set` 拒绝空/空白 key；凭据读取对空指针/0 长度返回 `None`，不构造空切片；补相关测试。
- [x] 4.3 补充：`grant_hub_dir` 与 `grant_translation_file` 改为 Rust 原生文件选择器命令，不接受渲染层任意路径；同步桌面 API/设置/译文调用与授权测试。
- [x] 4.4 F-39 盘点实际调用权限，`capabilities/default.json` 改为最小权限集合；`tauri.conf.json` 生产/开发 CSP 移除任意 `https:`，保留自身/IPC/本机回环与既有 IPv6 例外；更新 CSP 测试。
- [x] 4.5 F-40 `read_text_file` 与桌面扫描读取执行统一大小上限（与文档 2 MiB 口径一致），超限返回明确错误或跳过；补 Rust/桌面上限测试。
- [x] 4.6 F-43 主题洞察缓存命中恢复 `failed` 错误态，重新计算/成功清除旧错误；补组件或逻辑测试。

## 5. 文档校准

- [x] 5.1 F-41 `docs/desktop.md` 补齐译文导入/导出授权、hub 目录授权、写边界与读取上限说明，删除「完整原文/不截断」矛盾表述。
- [x] 5.2 F-42 更新 README/README.zh-CN 的测试文件数/用例数与桌面版本号（以实际测试结果与 `tauri.conf.json` 为准）；核对 `docs/manual.md` 等截断口径一致。

## 6. CI 与发布供应链

- [x] 6.1 F-44 `.github/workflows/ci.yml`、`release.yml` 的 Action 引用固定到完整 SHA 并注释版本号。
- [x] 6.2 F-44 为工作流与各 job 配置最小 `permissions`，仅发布 job 保留所需 `contents: write`。
- [x] 6.3 F-44 CI 增加桌面 Rust 主程序 `cargo check`/测试（含 `main.rs` 与命令模块），补充所需系统依赖安装步骤，避免仅测策略模块。
- [x] 6.4 审查 YAML 结构与权限范围，确认引用无浮动标签。

## 7. 验证与收尾

- [x] 7.1 运行 `npm run typecheck`、`npm run lint`、`npm run build`（如存在）与全量 vitest。
- [x] 7.2 运行 Rust 检查/测试（`cargo check`、策略模块测试、node Tauri backend 测试）并如实记录环境限制。
- [x] 7.3 运行 `npx openspec validate egm-remaining-remediation --strict`，确保全部 artifacts 校验通过。
- [x] 7.4 交付自审修正摘要，确认仅改动本 change 范围、未引入密钥或敏感日志。
