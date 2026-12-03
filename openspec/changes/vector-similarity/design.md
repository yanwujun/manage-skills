# Design

## Context

现有相似度在 `src/packages/core/src/core/similarity.ts` 中完成：词 + 字符 3-gram 特征 → MinHash/LSH 候选 → 加权 Jaccard 精算 → 并查集分组。`SkillRecord` 已有内容 hash，`mergeScan` 负责扫描刷新时保留手工字段。桌面端所有 IO 经受控 Tauri 命令，写入白名单限定 `~/.manage-skills/` 与已授权根内的 `SKILL.md`。当前没有任何嵌入运行时或向量存储依赖。

## Goals / Non-Goals

**Goals:**

- 在本机离线完成向量计算，默认不新增网络请求。
- 向量作为第二路候选，与词法结果并集，且不改变既有排序与人工确认流程。
- 远程提供方可选、默认关闭，外发范围与密钥存储可控。
- 向量索引增量更新，换模型或维度时可重建而不污染旧数据。

**Non-Goals:**

- 本轮不做独立「按描述搜技能」入口。
- 不做向量数据库、ANN 服务或跨机器同步。
- 不把向量写入目标 hub 或任何 Agent 目录。
- 不自研模型，不训练或微调。

## Decisions

### D1. 提供方接口与两套运行时

core 定义 `EmbeddingProvider`：`embed(texts: string[]): Promise<number[][]>`、`modelId`、`dimension`。文本预处理（`name + description + 正文`、512 token 截断、空白归一化）放在 core，提供方只负责编码。

- CLI：`onnxruntime-node` 加载本地 `model.onnx` 与 `tokenizer.json`。
- 桌面端：新增 Tauri 命令 `embed_texts`，Rust 侧用 `ort` 加载同一模型文件，避免在 WebView 里处理大模型与文件协议。
- 模型文件与 tokenizer 由构建脚本放入桌面包资源与 CLI 的 `dist/models/<model>/`，运行时只读。

备选：`@huggingface/transformers` 在两端共用——桌面 WebView 读取本地模型需要额外协议与内存开销，暂不采用。

### D2. 索引格式使用 NDJSON

索引文件 `~/.manage-skills/vectors/<provider>-<model>-<dim>.jsonl`，每行 `{ id, hash, model, dim, vector, updatedAt }`。写入采用临时文件 + 原子重命名；读取时同 id 以后出现的行为准。

理由：不引入原生 SQLite 依赖；2000 个 512 维 float32 向量约 4MB，全量读取在可接受范围。
备选：SQLite——查询更快，但 Node/桌面双端打包与 Windows 原生模块成本高，本轮收益不足。

索引增长到「失效行超过有效行 20%」时重写压缩；切换提供方不删除旧文件，切回时按模型与维度复用。

### D3. 隐私边界

- 默认 `provider: local`，模型随包分发，运行时零网络。
- 远程启用需一次确认；默认发送 `name + description`，`sendBody: true` 才发送正文。
- 请求体只含文本数组与模型名，不含本机路径、文件名或设备信息。
- API Key 存 Windows 凭据管理器；`config.json` 只存 `apiKeyRef`；无桌面环境从 `MANAGE_SKILLS_EMBEDDING_API_KEY` 读取。
- `localhost`/`127.0.0.1` 不弹隐私确认，但仍显示「外部嵌入：本地服务」标识。

### D4. 单一激活提供方与维度探针

`embedding.provider` 只能有一个值。远程启用时用固定探针文本调用一次，记录返回维度；索引文件名包含 provider、model、dim，三者任一变化都视为新索引。远程故障时只输出词法结果，不回退本机向量。

备选：本地 + 远程向量取并集——两个向量空间不可比，还需要双倍调用成本，放弃。

### D5. 候选并集与展示

- 词法路：保持现有 MinHash/LSH 与 Jaccard 阈值。
- 向量路：每个技能取余弦 top-k（默认 k=10），余弦 ≥0.85 才进入候选；每技能候选总数上限 20。
- 两路按技能对去重取并集；每对记录 `lexicalScore`、`descriptionScore`、`bodyScore` 与可选 `vectorScore`。
- 分组沿用现有并查集；组标记 `hasLexical` / `hasVector`。
- 列表默认按词法分排序；仅向量命中的对放在「语义相近」分区，不插入词法排序。

### D6. 阈值与批处理默认值

`embedding.vectorThreshold=0.85`、`embedding.topK=10`、`embedding.maxCandidatesPerSkill=20`、`embedding.batchSize=16`。远程请求并发 2，单批超时 30 秒；429/5xx 退避重试最多 2 次，仍失败则标记本次向量不可用。

这些值写入 `config.json` 后可调，验收时按真实技能库复核量调整。

### D7. 模型选型与打包

构建阶段在 `bge-small-zh-v1.5` 与 `multilingual-e5-small` 之间用 100 对真实技能样本实测：50 对真重复、50 对不重复，比较 recall 与复核队列长度。选定后把 int8 ONNX 与 tokenizer 固定版本、记录 sha256；安装包预计增加 40–60MB（模型 + 运行时）。

许可证在打包前核对，只接受允许再分发的模型；模型文件不进入 git 仓库，由构建脚本从固定地址获取并校验 hash。

### D8. CLI 表面

新增 `embedding status`、`embedding rebuild`；`audit` 增加 `--embedding on|off`。默认遵循 `config.json`，命令行开关只影响本次执行，不写回配置。

### D9. 日志与错误

日志只记录 provider、model、批次数、耗时与错误码；MUST NOT 记录技能正文或向量值。远程错误在界面显示端点主机名与 HTTP 状态，不显示 API Key。

## Risks / Trade-offs

- **小模型对中英混合语义较弱** → 用真实样本实测；若 recall 明显不足，退回「只启用词法」或换更大的本地模型（安装包增大，需重新评估 Q7A）。
- **两套 ONNX 运行时增加构建复杂度** → 在 CI 增加 CLI 与桌面两端的模型加载冒烟测试；模型与 tokenizer 共用，避免行为分叉。
- **NDJSON 全量读取随技能数增长** → 2000 条以内可接受；超过时按 provider 分片并在读取时只加载当前提供方文件；压缩阈值 20%。
- **远程端点不稳定或限流** → 批处理 + 退避；失败只降级词法，不阻塞审计。
- **模型许可证或来源不可控** → 打包前核对许可证，固定下载地址与 hash，模型文件不入库。
- **索引文件损坏** → 原子写入；读取失败时丢弃该文件并提示重建，不影响词法结果。
- **Keyring 在无桌面环境不可用** → 环境变量兜底；两者都没有时远程提供方不可启用。

## Migration Plan

1. `embedding` 配置全部可选；旧 `config.json` 不配置时按本机模型运行。
2. 旧索引 `schemaVersion` 不变；向量单独存放，不影响现有 `index.json`。
3. 关闭远程提供方即回到本机向量；删除 `~/.manage-skills/vectors/` 后下次运行自动重建。
4. 回滚：移除 `embedding` 配置并卸载模型资源即可恢复纯词法；旧版本忽略 `vectors/` 目录。

## Open Questions

- 最终模型在 `bge-small-zh-v1.5` 与 `multilingual-e5-small` 之间二选一，由 100 对真实样本实测决定；不影响规格与任务拆分，只影响打包资源。
- 本机模型运行时与模型资产尚未接入：需要 CLI 的 `onnxruntime-node` 依赖、桌面端 ONNX 运行时（原计划 Rust `ort`）与量化模型文件。当前环境 crates.io 不可达（`cargo` 拉取失败），仓库也没有 `.onnx` 资产，因此本机编码器目前只提供注入接口，远程提供方与向量管线已完成。待网络/模型资产可用后补 2.2–2.4 与 7.1–7.2。