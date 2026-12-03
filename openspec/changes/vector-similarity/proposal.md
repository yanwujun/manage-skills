# Proposal

## Why

现有相似度只做词法比较（MinHash + Jaccard），用词差很远但语义相近的技能不会被判成一组。用户要的是在保留词法结果的同时增加向量信号，并为后续向量检索留出接口；同时私有技能正文不能默认离开本机。

## What Changes

- 在 `~/.manage-skills/config.json` 新增 `embedding` 配置：默认使用本机进程内模型；可选启用 OpenAI 兼容的远程嵌入端点，默认关闭。
- 本机模型以 int8 量化文件随安装包分发，CLI 从同一模型目录读取，不发起模型下载。
- 向量以技能为单位按内容 hash 增量计算，存储在 `~/.manage-skills/vectors/`，按 provider + model + dimension 分文件隔离；换模型或维度需整库重建。
- 相似度候选改为两路并集：现有 MinHash/LSH 候选 + 向量余弦 top-k；组内同时展示词法分与向量分，默认排序仍按词法分。
- 向量只用于相似组候选生成，本轮不提供独立搜索框。
- 远程嵌入启用时：一次性确认并常驻状态标识；默认只发送技能 `name + description`，正文需显式开启；API Key 存 Windows 凭据管理器，`config.json` 只存引用。
- 远程端点不可用时只用词法结果并在界面标红，MUST NOT 静默回退本地向量。

## Capabilities

### New Capabilities

- `embedding-provider`: 本机与远程嵌入提供方的配置、隐私授权、密钥存储、向量索引、维度检测与故障处理。

### Modified Capabilities

- `similarity-detection`: 在词法候选之外增加向量候选并集，保留词法结果与默认排序。
- `similarity-review`: 相似组展示词法分与向量分，标注语义相近来源。
- `desktop-settings`: 新增嵌入提供方配置、远程启用确认、状态标识与凭据管理入口。

## Impact

- `src/packages/core/src/core/similarity.ts`：候选生成增加向量路，组内分数结构增加 `vectorScore`。
- 新增 `src/packages/core/src/core/embedding/`：提供方接口、文本预处理、批量嵌入、索引读写。
- `src/packages/core/src/storage/config-store.ts`、`types/index.ts`：新增 `embedding` 配置与向量索引类型。
- `src/apps/cli/src/commands/audit.ts`：支持 `--embedding on|off` 与重建索引提示。
- `src/apps/desktop/src/features/settings/`、`features/similarity/`：嵌入设置、状态标识、双分数展示。
- `src/apps/desktop/src-tauri/src/main.rs`：新增嵌入命令与凭据读写命令；模型文件作为 Tauri resource 打包。
- 依赖：CLI 与桌面端共用 `@huggingface/transformers`；CLI 走 Node ONNX 后端，桌面端走 WebView WASM，不新增云端依赖。
- 数据：`~/.manage-skills/vectors/<provider>-<model>-<dim>.jsonl`、`~/.manage-skills/models/<model>/`。