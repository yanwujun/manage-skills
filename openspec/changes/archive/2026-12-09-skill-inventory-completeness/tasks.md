# Tasks

## 1. 文件系统底层能力

- [x] 1.1 在 `src/packages/core/src/utils/fs.ts` 为 `FsEntry` 增加可选 `isSymbolicLink`，为 `FileSystemReader` 增加可选 `realpath(path): Promise<string | null>`，并同步 `SkillRecord` 的 `linkTarget`、`generated` 字段类型；运行 `npm run typecheck`（或仓库等价命令）确认无类型错误。
- [x] 1.2 在 `src/apps/cli/src/io/node-fs.ts` 实现 `realpath`（`fsp.realpath`，失败返回 null），`readDir` 输出 `isSymbolicLink` 并对链接项用跟随型 `fsp.stat` 填充 `isFile` / `isDirectory`；新增 Node 文件系统单测，用临时目录创建目录链接、文件链接与失效链接，断言三项字段正确。
- [x] 1.3 扩展 `src/packages/core/test/helpers/memory-fs.ts` 支持目录链接与 `realpath`，并让 `src/packages/core/test/helpers/node-fs.ts` 同步实现 `realpath`；运行现有扫描相关单测，确认全部通过。
- [x] 1.4 在 `src/apps/desktop/src-tauri/src/main.rs` 的 `FsEntry` 增加 `is_symbolic_link`（camelCase 输出），`read_dir` 对链接项用 `fs::metadata` 跟随判断目录并填充 `is_symlink`；新增 `realpath` 命令（复用 `canonical_string` + `normalize_str`）并注册到 `generate_handler!`；运行 `cargo check` 与 `cargo test`（含 `path_policy` 现有测试）确认通过。

## 2. 扫描引擎：链接、去重与生成物

- [x] 2.1 改造 `src/packages/core/src/core/scan.ts` 的 `collectSkillFiles`：跟随目录链接递归、跳过名为 `.skills` 的目录、进入目录与读取 `SKILL.md` 前用真实路径集合去重；新增单测覆盖「链接目录被收录」「两个链接指向同一目录只出一条」「链接环可终止」「`.skills` 内副本被跳过」，全部通过。
- [x] 2.2 在 `readSkill` 记录 `link: "symlink"` 与 `linkTarget`（文件真实路径），失效链接沿用 `invalid` + `linkBroken`；单测断言链接目录下的技能带 `linkTarget`。
- [x] 2.3 实现 Magpie 路由生成物识别（目录名 `magpie-skills` + frontmatter name `magpie-skills` + 正文含 `SKILL.md: <路径>` 行），写入 `generated: "magpie-router"`；单测覆盖命中与同名手写技能不命中两种情况。
- [x] 2.4 为 `ScanOptions` 增加 `caseInsensitive`，并在 CLI `scan` 与桌面端扫描调用处传入平台判断；单测验证 Windows 大小写不同的同一真实路径只产生一条记录。

## 3. 实例解析与桌面端一致性

- [x] 3.1 修改 `src/apps/desktop/src/api/adapter.ts` 的 `scanAndSaveIndex`：扫描前加载配置并调用 `resolveScanRoots`，再执行 `scanInstances`；验证方式：临时在 `config.json` 增加一个测试扫描根，桌面端扫描后索引出现其技能，删除配置后重新扫描消失。
- [x] 3.2 在 `src/packages/core/src/storage/config-store.ts` 增加 `addScanRoot` / `removeScanRoot`（保留其它字段、规范化路径去重、配置解析失败时拒绝写入），并补充单测覆盖新增、重复添加、移除与损坏配置。
- [x] 3.3 在 `src/apps/desktop/src-tauri/src/main.rs` 的 `AppState` 增加从 `config.json` 加载的 `scan_roots`，`policy()` 与 `list_allowed_roots` 使用并集，`remove_root` 同时清理并集与 `desktop-settings.json`，并在前端写完配置后可刷新；运行 `cargo test` 验证授权并集与移除行为。
- [x] 3.4 修改 `src/apps/desktop/src/App.tsx` 的「添加扫描根」为先写共享 `scanRoots` 再 `allow_root`，`src/apps/desktop/src/features/settings/SettingsView.tsx` 的移除同步删除共享 `scanRoots`；验证方式：桌面端添加目录后 `config.json` 出现条目，移除后条目消失且重新扫描不再收录。
- [x] 3.5 更新 README/配置说明，写明 `scanRoots` 推荐新增 `~/.agents/skills`、目录链接会被跟随、`.skills/` 会被跳过、生成物不参与审计与相似度；验证方式：按文档步骤在一台机器上能复现扫描结果。

## 4. 审计与相似度排除生成物

- [x] 4.1 在 `src/packages/core/src/core/audit.ts` 的 `buildAuditReport` 入口过滤 `generated` 记录；新增单测断言生成物不进入任何分类与计数。
- [x] 4.2 在 `src/packages/core/src/core/similarity.ts` 的 `computeSimilarity` 中于构建 `prepared` 与 `sourceDigest` 之前过滤 `generated` 记录；新增单测断言生成物不产生候选对，且仅生成物变化不影响结果摘要。

## 5. 验收与集成

- [x] 5.1 在本机 `~/.manage-skills/config.json` 增加 `~/.agents/skills` 扫描根（`agent: "custom"`，`label` 标注共享技能目录），执行 CLI `scan` 后核对索引：`.agents` 39 项、`.cursor` 11 个链接技能均存在，重复路径与环无重复记录。
- [x] 5.2 在同一份配置下分别执行 CLI `scan` 与桌面端「扫描刷新」，比对两端技能路径集合一致；验证方式：导出两份索引路径清单做集合比较，差异为空。
- [x] 5.3 在 Docker 内运行仓库测试脚本 `scripts/test-in-docker.ps1`（或等价 `npm test`），确认 core 单测与 Rust 测试全部通过，记录命令与结果。
