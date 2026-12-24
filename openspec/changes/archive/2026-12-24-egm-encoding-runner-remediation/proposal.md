# Proposal

## Why

EGM 评审核实了两类数据安全与平台可用性问题：

- **F-15**：`utf8Decode` 对畸形字节抛 `RangeError` 或静默产出乱码；同步备份/恢复、hub/来源扫描与桌面读取都按文本处理，GBK 或非法字节的 `SKILL.md` 在备份、写入或恢复时被改写为乱码，甚至中断整批同步。
- **F-17 / F-18**：Windows 上 npm 安装的 CLI 常解析到 `.cmd` shim，Node 直接 `execFile` 会抛 `spawn EINVAL`；评测还把完整 prompt 作为 argv 传入，长 prompt 会超出命令行上限，`-` 开头还会被当成选项。

这些问题会让备份不可恢复、评测在 Windows 上整体不可用，需要在其余下一批项之前修复。

## What Changes

- **严格 UTF-8 与字节级文件操作**：`utf8Decode` 先校验 UTF-8，非法字节抛明确错误；`FileSystem` 新增可选字节级原子写 `writeFileAtomic`；同步的备份、预恢复、恢复与 prune 均按原始 bytes 读写并计算 hash；缺少字节级原子写能力时同步与恢复 fail-closed。
- **非法编码显式处理**：来源文件非有效 UTF-8 时该同步条目记为 `failed` 并给出原因；hub 扫描返回 `invalid` 列表并在计划生成时排除、在预演中报告数量；来源仓库扫描将非法 UTF-8 技能标记为 `invalid`，非法 LICENSE 候选跳过。
- **桌面端字节保真与严格解码**：Rust 侧新增字节读写命令，`read_text_file` 严格解码不再 lossy，预览截断只裁到完整 UTF-8 边界；桌面同步执行改为读取来源 bytes、字节级原子写入与字节备份。
- **评测运行器配置与 Windows 兼容**：`evalRunner.input` 可选 `stdin`（默认）或 `argv`；默认通过 stdin 传 prompt；argv 模式限制 20,000 字符、`-` 开头前补 `--`；Windows `.cmd`/`.bat` 通过 `cmd.exe /d /s /c` 并正确转义以启动。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `sync-execution`: 字节级备份、写入、恢复与 prune；非法来源编码显式失败；缺少字节级原子写能力时拒绝执行。
- `sync-plan`: hub 非法 UTF-8 技能进入 `invalid` 报告并从计划排除，预演报告编码无效技能数量。
- `source-pull`: 来源扫描对非 UTF-8 `SKILL.md` 标记 `invalid`，对非 UTF-8 LICENSE 跳过，不崩溃。
- `skill-eval`: 运行器默认 stdin 传 prompt，可配置 `argv` 回退；Windows `.cmd`/`.bat` 可正常启动。

## Impact

- 核心包修改：`src/packages/core/src/utils/encoding.ts`、`src/packages/core/src/utils/fs.ts`、`src/packages/core/src/core/sync-executor.ts`、`src/packages/core/src/core/sync.ts`、`src/packages/core/src/core/hub.ts`、`src/packages/core/src/core/source.ts`、`src/packages/core/src/core/link-mode.ts`、`src/packages/core/src/core/eval-runner-config.ts`、`src/packages/core/src/types/index.ts`。
- CLI 修改：`src/apps/cli/src/io/node-fs.ts`、`src/apps/cli/src/io/runner.ts`、`src/apps/cli/src/commands/eval.ts`。
- 桌面端修改：`src/apps/desktop/src-tauri/src/main.rs`、`src/apps/desktop/src/api/fs.ts`、`src/apps/desktop/src/api/adapter.ts`、`src/apps/desktop/src/features/sync/execute.ts`、`src/apps/desktop/src/demo/backend.ts`。
- 测试修改/新增：core 的 `encoding.test.ts`、`sync-executor.test.ts`、`hub.test.ts`、`source-scan.test.ts`、`eval.test.ts` 与 helper `memory-fs.ts` / `node-fs.ts`；CLI 的 `runner.test.ts`、`node-fs.test.ts`；桌面端 `archive-flow.test.ts`、`source-service.test.ts`、`helpers/node-sync-deps.ts`。
- 文档对齐：`docs/eval.md`、`docs/sync.md`。
- 不新增运行依赖；不改 F-16 / F-05 / F-03 / F-08 / F-09 / F-21 等其它评审项。
