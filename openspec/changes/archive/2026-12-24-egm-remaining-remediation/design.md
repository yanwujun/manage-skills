# 设计：EGM 剩余问题整改

## 设计原则

- 优先复用现有校验与解析函数（如 `isValidGitUrl`、hub 解析、执行器写前复核），不新增平行实现。
- 安全边界在 core 纯函数与 Rust 命令层各自收口，策略保持可单测。
- 不改变已有数据格式；仅对缺失的必填字段、非法输入与碰撞场景失败关闭。
- 文档与测试作为同一变更的交付物，随行为一起更新。

## 各问题设计

### F-19 远程 hub 缓存隔离

- `src/apps/cli/src/io/paths.ts` 不再提供固定 `cache/hub` 作为所有远程 hub 目录。新增纯函数/工具按 `normalizeHubUrl(url)` 的哈希或安全 slug 派生 `cache/hub/<slug>-<hash8>`。
- `resolveHub` 在判断远程地址前调用现有 URL 校验（复用 `isValidGitUrl`/hub 地址校验，不允许空白、控制字符与选项注入）；本地路径保持原样返回，不落到缓存目录。
- 缓存拉取复用已有 git 控制与目录检查，不改变本地 hub 只读语义。
- 测试：`cli` hub 解析单测，两个不同 URL 缓存路径不同、非法地址在 git 前拒绝、本地路径不建缓存目录。

### F-20 `sync --hub` 统一解析

- `src/apps/cli/src/commands/sync.ts` 去掉直接使用 `options.hub` 的分支，调用与 diff 同一的 `resolveHub`；`--hub` 可重复/可选语义按现有 diff 对齐，若仅支持单值则在帮助文本写清。
- `cli.ts` 帮助中 `--hub` 描述改为「本地路径或远程 URL」，与 diff 一致。
- 复用 F-19 的地址校验与缓存隔离，避免 sync 把 URL 当本地目录。
- 测试：sync dry-run 使用远程 stub/本地目录均可解析；非法 URL 报错。

### F-21 `eval --json` 纯 JSON

- `src/apps/cli/src/commands/eval.ts` 中所有进度/预计调用/临时目录输出改为 `process.stderr.write`（或统一 logger 流），最终结果通过 `JSON.stringify` 一次性写 `stdout`。
- `--json` 模式下错误也输出结构化 JSON 到 stdout 或按既有 CLI 错误契约输出到 stderr；确保 stdout 不含提示文本。
- 测试：捕获 stdout 执行 `JSON.parse`；断言进度文本仅出现在 stderr。

### F-22 `classify --dry-run` 只读

- `src/apps/cli/src/commands/classify.ts` 将 `saveCategory`/索引写入移入 `if (!options.dryRun)`；dry-run 只构造变更计划并打印「将写入」信息。
- 不改变正式分类写入格式与来源优先级。
- 测试：dry-run 前后分类索引与目标文件字节不变；非 dry-run 仍写入。

### F-23 `source --json` 生效

- `src/apps/cli/src/commands/source.ts` 已有 `json?: boolean` 但未分支。为 list/status 等只读查询实现 JSON 输出，结构包含来源 id、url、revision、状态与错误；错误时同样遵守 `--json` 契约。
- 写操作（add/remove/update 等）若保留人类输出，在 `--json` 下返回操作结果对象，保证可解析。
- 测试：各子命令 `--json` stdout 可解析；默认输出保持原样。

### F-24 测试超时稳定

- `vitest.config.ts` 增加全局 `testTimeout`（如 20s）与 `hookTimeout`（如 20s），避免真实子进程/IO 用例在默认 5s 下受并发波动影响。
- `src/apps/cli/test/runner.test.ts` 对真实子进程用例显式设置测试超时（大于内部 `timeoutMs: 10_000`，例如 30s），必要时减少并发共享环境冲突；不通过放大内部超时掩盖真实挂起。
- 验证：全量 vitest 连续运行无偶发超时；单测失败信息仍准确。

### F-25 显式 source id 安全

- `src/packages/core/src/core/source.ts` 的 `sourceIdFor` 在规整后检查结果是否为 `.`、`..`、全点号或空串；命中则丢弃显式 id，回退到 `slug-hash` 派生。
- 仍然只允许 `[A-Za-z0-9._-]`，不改变合法显式 id 行为。
- 测试：`.`、`..`、`...`、`../x`、`a/b` 等用例；断言结果不包含路径穿越段且目录安全。

### F-26 hub 对比不跟随符号链接

- `src/packages/core/src/core/hub.ts` 中 `isDirectory`、`readHubSkill` 改为使用 `lstat`/不跟随链接的元数据（`FileSystemReader` 已支持，若缺则在类型与实现补齐）。链接项直接视为不存在或无效，不读取目标内容。
- 布局识别枚举目录时同样跳过链接目录；错误信息按既有 invalid skill 结构展示。
- 测试：构造临时 hub，使用符号链接（Windows 测试按能力跳过或使用可用 junction 封装）指向外部目录/文件；断言不读取目标、不进入差异结果。

### F-27 `targetHash` 必填

- `src/packages/core/schema/sync-plan.schema.json` 将 `targetHash` 加入 `required`，类型为 `string | null`；core 计划类型改为 `targetHash: string | null`，`validateSyncPlan` 要求字段存在，并对目标已存在条目校验合法十六进制哈希、创建类要求 `null`。
- `src/packages/core/src/core/sync.ts` 创建条目显式写 `targetHash: null`，更新/冲突/跳过条目写已有哈希。
- `src/packages/core/src/core/sync-executor.ts` 与桌面 `features/sync/execute.ts` 删除 `item.targetHash &&` 静默跳过：字段缺失直接失败；目标存在而 `targetHash` 为 `null`（计划后出现）跳过；目标存在且预期哈希不匹配跳过；目标消失而预期哈希非空按计划后变化跳过。
- 测试：手工删除 `targetHash` 的计划被解析/执行拒绝；创建类 `null` 遇到已存在目标不覆盖；合法计划通过。

### F-29 来源文件大小上限

- `src/packages/core/src/core/source.ts` 读取 `SKILL.md` 与 `LICENSE` 前先 `stat` 检查 `size > maxFileBytes`；超限直接记录对应错误状态并跳过读取。`hashSkillDirectory` 既有检查保持复用或抽公共 `readBoundedText`。
- 不改变正常文件解析与哈希结果。
- 测试：构造超过上限的 SKILL.md/LICENSE，用触发读取的扫描入口验证未读取完整内容且其他技能正常。

### F-30 备份目录名唯一

- `src/packages/core/src/core/sync-executor.ts` 保留 `timestampOf` 秒级格式作为首选名；在创建备份目录前检查目标存在性，冲突时追加 `-2`、`-3`…并在循环中原子创建目录（已存在则重试）。
- 备份清单/manifest 使用实际选中的目录名，恢复与桌面端识别保持兼容（时间戳前缀 + 可选数字后缀）。若桌面备份名校验仅允许严格时间戳，同步放宽为允许该后缀并在文档说明。
- 测试：固定 `now` 连续两次同步产生不同目录且第一次内容完整。

### F-31/F-32 同步文档对齐

- 将 `docs/sync.md` 等文档中 `~/` 路径示例改为占位符 `<manage-dir>`/`<home>` 并补充 Windows 对应说明；修正「删除需 prune」之类描述为实际存在的 `backup prune`（如 CLI 仅支持 `backup prune` 则只写该命令）。
- 检查帮助文本与文档命令一致性。
- 验证：全文检索 `~/`、`prune` 残留，人工核对示例命令可执行或明确为占位符。

### F-37 `copy_dir` 路径与暂存约束

- `main.rs` 的 `copy_dir` 调整顺序：先 `authorize_read(from)`、`authorize_target_clone(&to)`；解析/规范化 `from` 与 `to`，拒绝 `to == from`、`to` 位于 `from` 子树，也拒绝 `from` 位于 `to` 子树（替换会删除自身来源）；
- 目标父目录必须位于允许克隆根内且已存在或可安全创建；任何 `create_dir_all` 放在全部授权/包含校验之后，避免目标为 `~/.manage-skills` 时在 `$HOME` 建临时目录。暂存目录使用唯一名并在所有错误分支清理。
- 测试：Rust 单元测试覆盖重叠路径、越界目标、授权失败无残留目录；正常复制/替换保持备份恢复行为。

### F-38 embedding key 安全

- `embedding_key_set` 对 `key.trim().is_empty()` 返回错误（原样保存非空 key，不自动 trim 用户密钥）。`embedding_key_get`/FFI 读取在 `credential_blob.is_null() || credential_blob_size == 0` 时直接返回 `None`，仅非空时构造切片。
- 测试：空/空白 key 拒绝；空 blob 路径不崩溃（纯函数可测部分抽出 `decode_blob`）。

### F-39 Tauri 权限与 CSP 收紧

- 盘点桌面端实际使用的 core/window/dialog/updater/process 命令；`capabilities/default.json` 改为对应最小 allow 权限集合，移除不需要的 `dialog:default`、`process:default` 等宽泛默认。若某默认项由自定义 Rust 命令替代（如扫描根/hub/译文选择器走 `rfd` 或现有 dialog），则移除插件默认权限。
- `tauri.conf.json` 生产与开发 CSP 的 `connect-src` 移除任意 `https:`，只保留 `'self' ipc: http://ipc.localhost http://localhost:* http://127.0.0.1:* http://[::1]:*`（dev 仅额外保留 Vite devUrl/ws）；保留既有 `object-src 'none'` 等。
- 现有远程 embedding 配置若当前不在渲染层发起请求，不受影响；未来远程调用通过 Rust 命令实现。
- 测试/校验：`tauri-csp.test.ts` 更新断言不含 `https:` 通配；capability 配置与实际权限审计清单写入文档任务。

### 补充：hub 目录与译文文件原生授权

- `main.rs` 将 `grant_hub_dir`、`grant_translation_file` 改为无路径参数的原生选择器命令（复用 `pick_scan_root` 所用 dialog 库），选择后校验 canonical 真实路径并写入授权状态/返回结果；若保留内部路径函数则设为私有不暴露给渲染层。
- 同步改 `src/apps/desktop/src/api/fs.ts` 与设置/译文界面调用新命令；更新 `path_policy.rs`/现有授权测试。
- 测试：Rust 授权状态测试覆盖选择后授权生效与真实路径校验；前端类型检查通过。

### F-40 桌面读取大小上限

- 在 Rust 定义统一常量（例如 `MAX_TEXT_FILE_BYTES = 2 MiB`，与文档既有截断口径对齐），`read_text_file` 先 `metadata().len()` 检查，超限返回错误。
- 桌面扫描 `api/adapter.ts`/`fs.ts` 读取 `SKILL.md` 前检查 `stat.size`，超限按技能错误/跳过处理，不调用 `readFile` 读取大文件；与 preview/insights 的 2MB 限制保持一致。
- 测试：vi/Rust 单测构造超限文件，断言返回错误/跳过且未发生大文件读取；docs 更新上限描述。

### F-41/F-42 文档校准

- `docs/desktop.md` 补齐译文导入/导出授权、hub 目录授权、扫描根原生选择器、写白名单边界与读取上限；删除「完整原文/不截断」等与 2MB 口径矛盾表述。
- README/README.zh-CN 更新测试文件数/用例数与桌面版本（以实际执行结果为准），避免写死易过期数字或改为「见 CI/测试命令」。
- 验证：文档与 `tauri.conf.json`、实现常量逐项核对。

### F-43 主题洞察缓存命中恢复失败态

- `InsightsView.tsx` 缓存命中分支同时设置/恢复 `failed` 字段（由缓存结构决定，若缓存未存错误则缓存结果不应在失败时写入或需把失败态一并缓存）；重新计算开始与成功时清空旧错误。
- 测试：组件或逻辑单测覆盖缓存命中恢复失败提示、成功清除错误。

### F-44 CI/发布供应链加固

- `.github/workflows/ci.yml`、`release.yml` 中 `actions/checkout`、`setup-node`、`rust-toolchain`、`tauri-action` 等全部改为完整 SHA 引用并注释版本。
- 顶层/各 job 增加最小 `permissions`（默认 `contents: read`），发布 job 仅保留上传/Release 所需 `contents: write`。
- CI Rust 步骤从仅 `test:rust` 扩展为先 `cargo check`/测试桌面 crate 主程序（含 `main.rs`，确保 Linux 下系统依赖在 workflow 安装或使用明确容器/apt 步骤），再跑策略模块测试；避免因缺系统库静默跳过。
- 验证：YAML lint/本地审查 `uses:`、`permissions:`；CI 配置可解析。

## 备选方案

| 问题 | 备选 | 未采用原因 |
|---|---|---|
| F-19 远程 hub 缓存 | 继续单目录、拉取前清空 | 并发/多 hub 对比互相覆盖，且清理可能误删其他 hub 缓存 |
| F-24 超时 | 只调高 runner 内部 timeout | 掩盖真实挂起；全局测试超时仍可能倒挂 |
| F-27 兼容旧计划 | 缺失 `targetHash` 时执行期补算 | 破坏「计划即快照」与写前复核语义，TOCTOU 风险 |
| F-30 备份名 | 时间戳改毫秒 | 桌面/恢复入口按秒级格式校验，兼容成本高；碰撞追加后缀即可 |
| F-37 copy_dir | 只校验 `to` 不在 `from` 内 | 仍会在授权失败前建目录，且在 `$HOME` 遗留临时目录 |
| F-39 CSP | 保留 `https:` 并把远程调用改成 Rust 命令同时放开 | 双标准；直接移除渲染层远程通配更小更安全 |
| 补充授权 | 保留渲染层路径参数加校验 | 任意路径仍可触发授权弹窗/状态污染，无法证明来自用户选择 |

## 风险与缓解

- **计划格式收紧**：旧计划缺少 `targetHash` 会被拒绝。缓解：计划由 core 重新生成；错误信息指明字段缺失与重新生成方法。
- **备份名后缀兼容**：桌面恢复/校验若只接受纯时间戳需同步调整正则与测试，避免旧备份不可恢复。
- **CSP 收紧影响远程 embedding**：当前渲染层无远程请求；在文档与错误提示中说明远程访问走 Rust 通道，避免用户误配后难排查。
- **capability 收紧漏权限**：按真实调用点逐项盘点并通过桌面构建/运行验证；保留必要的核心事件权限。
- **F-41/F-42 文档数字**：以最终测试运行结果和 `tauri.conf.json` 为准更新，避免再次漂移。
