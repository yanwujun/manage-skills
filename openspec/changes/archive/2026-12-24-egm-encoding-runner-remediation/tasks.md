# Tasks

## 1. 严格 UTF-8 与字节级文件操作

- [x] 1.1 `utf8Decode` 入口增加 `isValidUtf8` 校验，非法字节抛明确错误
- [x] 1.2 `FileSystem` 增加可选 `writeFileAtomic(path, Uint8Array)`，Node 与测试内存实现落地
- [x] 1.3 `sync-executor` 的备份、预恢复、恢复、prune 改为原始字节读写，缺少字节级原子写时 fail-closed
- [x] 1.4 `link-mode` copy/备份优先使用字节级原子写
- [x] 1.5 非 UTF-8 来源文件使对应同步条目失败并报告原因

## 2. hub / 来源扫描与计划排除

- [x] 2.1 `scanHub` 返回 `invalid` 列表，非 UTF-8 `SKILL.md` 标记原因
- [x] 2.2 `buildSyncPlan` 将 `invalid` 计入 `excluded.encoding` 并排除，预演输出编码无效数量
- [x] 2.3 `scanSourceRepo` 对非 UTF-8 `SKILL.md` 标 `invalid`；`readSourceLicense` 跳过非 UTF-8 候选

## 3. 桌面端字节保真

- [x] 3.1 Rust 新增 `read_file_bytes` / `write_file_atomic_bytes`，`read_text_file` 严格 UTF-8，预览截断裁到完整字符边界
- [x] 3.2 桌面 API adapter 映射字节读写，同步执行改为读取来源 bytes、字节级原子写与字节备份
- [x] 3.3 桌面 demo backend 与测试 helper / source-service mock 补齐新命令

## 4. 评测运行器

- [x] 4.1 `EvalRunnerConfig.input` 支持 `stdin`（默认）/ `argv` 并通过配置校验
- [x] 4.2 CLI `runCommand` 默认 stdin 传 prompt，argv 上限 20,000 字符与 `--` 保护
- [x] 4.3 Windows `.cmd` / `.bat` 经 `cmd.exe /d /s /c` 转义启动，`windowsVerbatimArguments` 生效
- [x] 4.4 `eval` 命令把 `runner.input` 传入执行器

## 5. 测试与验证

- [x] 5.1 新增/更新 core 编码、同步执行、hub、来源扫描、eval 配置测试
- [x] 5.2 新增 CLI runner 默认 stdin / argv 保护 / Windows 真实 `.cmd` 用例与 node-fs 字节原子写测试
- [x] 5.3 新增桌面端非 UTF-8 字节备份与写入保真测试
- [x] 5.4 `npm run typecheck` 通过
- [x] 5.5 `npm run lint` 通过
- [x] 5.6 `npx vitest run` 全量通过
- [x] 5.7 `cargo check`（desktop/src-tauri）通过

## 6. 文档与 OpenSpec

- [x] 6.1 更新 `docs/eval.md` 的 `input` 配置与 Windows `.cmd` 说明
- [x] 6.2 更新 `docs/sync.md` 与 `docs/manual.md` 的字节级备份/恢复与编码说明
- [x] 6.3 运行 `openspec validate egm-encoding-runner-remediation --strict`
