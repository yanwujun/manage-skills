# Design

## 编码与字节保真（F-15）

### 严格解码

- `utf8Decode(bytes)` 入口先执行 `isValidUtf8(bytes)`，非法时抛 `Error('无效的 UTF-8 编码')`，不再出现 `RangeError` 或静默替换乱码。
- 所有「读取文本」入口保持显式校验：扫描（已有）、hub、来源扫描、同步来源、桌面读取与预览。

### 字节级原子写入

- `FileSystem` 增加可选 `writeFileAtomic?(path, content: Uint8Array)`；Node 实现写临时文件再 rename，保留原始字节；内存实现把合法 UTF-8 存为字符串、非法字节存为二进制表。
- `executeSyncPlan`、`restoreBackup`（含 pre-restore）、`pruneSkill` 在缺少 `writeFileAtomic` 时 fail-closed 报错，拒绝执行/恢复，避免退回文本读写破坏字节。
- 备份、恢复、pre-restore 与 prune 备份均直接传 `Uint8Array`，hash 基于原始 bytes 计算。
- `link-mode` 的 copy 与备份分支优先使用字节级原子写，保持既有回退能力。

### 非法编码的显式结果

- 同步来源非有效 UTF-8：`executeItem` 返回 `failed`，原因「来源文件不是有效 UTF-8 编码」，不读取/写入乱码。
- hub 扫描：`readHubSkill` 遇到非法 UTF-8 返回 `invalid` 项（name / path / reason）；`scanHub` 汇总并按 name 排序；`buildSyncPlan` 将其计入 `excluded.encoding` 并加入 excluded names；预演输出「编码无效技能 N 个」。
- 来源扫描：非 UTF-8 `SKILL.md` 生成 `status: 'invalid'` 且 error 为「文件不是有效 UTF-8 编码」，目录 hash 仍计算；`readSourceLicense` 跳过非 UTF-8 候选。
- 桌面 Rust 侧：`read_file_bytes` / `write_file_atomic_bytes` 提供字节通道；`read_text_file` 使用 `String::from_utf8` 严格解码并报错；预览截断时允许末尾不完整 UTF-8 序列并裁到 `valid_up_to`；桌面同步执行改走字节读写。

## 评测运行器（F-17 / F-18）

### 传入方式

- `EvalRunnerInput = 'stdin' | 'argv'`；`EvalRunnerConfig.input` 可选，默认 `'stdin'`；`resolveEvalRunner` 校验非法值并抛错。
- CLI `runCommand`：
  - `stdin`：prompt 通过子进程 stdin 写入，不占 argv；stdin 关闭（EPIPE）时忽略写入错误；
  - `argv`：prompt 长度超过 `MAX_ARGV_PROMPT_CHARS = 20000` 时直接返回失败结果并提示改用 stdin；prompt 以 `-` 开头且参数末尾不是 `--` 时先追加 `--`。

### Windows `.cmd` 启动

- 当 `process.platform === 'win32'` 且 executable 以 `.cmd` / `.bat` 结尾时，通过 `ComSpec`（缺省 `cmd.exe`）以 `/d /s /c` 启动，命令与参数按 `cmd` 规则转义（参考 cross-spawn 的 escape/parse 逻辑），并设置 `windowsVerbatimArguments: true`，避免 `spawn EINVAL` 与引号/元字符被错误解释。
- 非 `.cmd`/`.bat` 继续直接 `execFile`，不经过 shell。
- `maxBuffer` 提升至 16MB，输出按 utf8 解码。

## 兼容性

- 既有配置未写 `input` 时行为变为 stdin；若外部 CLI 不支持 stdin 读 prompt，用户需显式配置 `"input": "argv"`。
- `FileSystem.writeFileAtomic` 为可选能力；未实现的第三方/测试适配器会在同步/恢复时收到明确错误，而不是静默退化。
- 计划快照 schema 无需变化；新增 `excluded.encoding` 为可选字段向后兼容。
