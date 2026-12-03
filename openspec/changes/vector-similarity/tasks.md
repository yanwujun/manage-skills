# Tasks

## 1. 配置与类型

- [x] 1.1 在 `src/packages/core/src/types/index.ts` 增加 `EmbeddingConfig`（provider、local、remote、thresholds、batchSize）与向量索引记录类型；运行 `npm run typecheck` 确认无类型错误
- [x] 1.2 在 `src/packages/core/src/storage/config-store.ts` 实现 `getEmbeddingConfig` 与原子更新，缺省 provider 为 `local`、remote `enabled=false`；单测覆盖缺省值、非法 provider、缺字段，`npm test -- config-store` 通过
- [x] 1.3 新建 `src/packages/core/src/storage/vector-store.ts`，按 D2 实现 NDJSON 向量索引的读取、追加、压缩与按 provider/model/dim 命名；单测覆盖同 id 后写覆盖、损坏文件丢弃、失效行超过 20% 触发压缩，`npm test -- vector-store` 通过

## 2. 文本预处理与本地提供方

- [x] 2.1 在 `src/packages/core/src/core/embedding/text.ts` 实现 `name + description + 正文` 拼接、512 token 截断与空白归一化；单测覆盖超长正文、空描述、中文与代码块，`npm test -- embedding-text` 通过
- [ ] 2.2 定义 `EmbeddingProvider` 接口与本地提供方适配器；CLI 端用 `onnxruntime-node` 加载模型与 tokenizer，模型路径来自 `dist/models/<model>/`；集成测试在临时模型桩上验证批量输入返回固定维度，`npm test -- embedding-local` 通过
- [ ] 2.3 新增 Tauri 命令 `embed_texts`，Rust 侧用 `ort` 加载同一模型，限制单次输入条数与文本长度；在桌面端冒烟调用一次，确认返回维度与 CLI 一致
- [ ] 2.4 增加构建脚本：把选定模型与 tokenizer 复制到桌面包资源与 CLI `dist/models/`，记录 sha256；运行构建后核对产物存在且 hash 与清单一致

## 3. 向量索引与增量

- [x] 3.1 实现按技能内容 hash 的增量嵌入：hash 未变跳过、变化才调用提供方、被删除技能清理失效行；单测覆盖新增、修改、删除、重复执行，`npm test -- embedding-increment` 通过
- [x] 3.2 实现维度探针与索引键校验：provider/model/dim 任一变化视为新索引，维度不符拒绝混用；单测覆盖切换提供方与切回复用，`npm test -- embedding-dimension` 通过
- [x] 3.3 实现 `embedding status` 与 `embedding rebuild` CLI 命令，输出当前提供方、模型、维度、索引条数与重建结果；集成测试验证重建后条数与技能数一致

## 4. 候选合并与分数

- [x] 4.1 在 `src/packages/core/src/core/similarity.ts` 增加向量 top-k 候选（余弦 ≥0.85、k=10、每技能上限 20），与现有 LSH 候选取并集；单测覆盖仅词法、仅向量、两路重叠、向量不可用，`npm test -- similarity-vector` 通过
- [x] 4.2 扩展相似对与相似组结构，记录 `lexicalScore`、`descriptionScore`、`bodyScore`、可选 `vectorScore` 与 `hasLexical`/`hasVector`；单测覆盖向量分缺失与仅向量命中，`npm test -- similarity-score` 通过
- [x] 4.3 实现仅向量命中对的「语义相近」分区与默认排序保持不变；单测断言词法排序优先、向量分组单独输出，`npm test -- similarity-order` 通过

## 5. 远程提供方与隐私

- [x] 5.1 实现 OpenAI 兼容客户端：`/v1/embeddings` 请求、批量输入、30 秒超时、429/5xx 退避重试 2 次；用本地 mock 服务器测试成功、超时、维度错误，`npm test -- embedding-remote` 通过
- [x] 5.2 实现外发范围控制：默认只发 `name + description`，`sendBody=true` 才发正文，请求不含路径；单测断言请求体内容，`npm test -- embedding-privacy` 通过
- [x] 5.3 实现 API Key 存取：Windows 凭据管理器写入/读取/清除，环境变量 `MANAGE_SKILLS_EMBEDDING_API_KEY` 兜底，`config.json` 出现明文 `apiKey` 时忽略并告警；单测覆盖三种来源与明文拒绝，`npm test -- embedding-key` 通过
- [x] 5.4 实现远程故障降级：失败时只输出词法结果、界面标记向量不可用、不得回退本机向量；集成测试用不可达端点验证结果与错误信息

## 6. 桌面设置与界面

- [x] 6.1 在 `SettingsView.tsx` 增加提供方选择、远程端点与工具配置、发送正文开关、凭据录入/清除、当前模型与维度展示；组件测试覆盖保存与切换提示，`npm test -- desktop-embedding-settings` 通过
- [x] 6.2 实现首次启用远程的隐私确认对话框与常驻状态标识（含 `localhost` 例外）；手动冒烟验证确认、取消与标识显示
- [x] 6.3 在相似组视图展示词法分、向量分与「语义相近」标记，向量不可用时顶部提示；组件测试覆盖双分数与降级提示，`npm test -- similarity-review-vector` 通过

## 7. 集成、性能与兼容性

- [ ] 7.1 用 100 对真实技能样本（50 真重复、50 不重复）比较 `bge-small-zh-v1.5` 与 `multilingual-e5-small` 的 recall 与复核队列长度，记录选型结论与最终模型 hash
- [ ] 7.2 用 500 份平均 4KB 技能验证纯词法全量计算仍在 5 秒内；开启向量后记录首次嵌入耗时与增量耗时，确认增量只处理变化技能
- [x] 7.3 用旧版 `config.json` 与 `index.json` 启动 CLI 与桌面端，确认默认本机模型可运行、无向量索引时自动建立；关闭远程后确认回到本机向量
- [x] 7.4 更新 `README.md`/`README.zh-CN.md` 的向量相似度、远程提供方与隐私说明，按文档步骤实际执行一遍确认可复现

## Workflow follow-up

- 完成评审后按项目流程归档 change。
- 归档前确认 `openspec validate vector-similarity` 通过。
## Deferred (remote-only delivery)

- 本次按远程 OpenAI 兼容端点交付；以下任务因环境限制暂缓，待模型资产与网络可用后补：
  - 2.2 本机 ONNX 编码器（需要模型与 tokenizer）
  - 2.3 Tauri `embed_texts`（crates.io 不可达，无法新增 Rust ONNX 运行时）
  - 2.4 模型打包脚本
  - 7.1 真实模型选型基准
  - 7.2 真实模型首次/增量嵌入耗时
