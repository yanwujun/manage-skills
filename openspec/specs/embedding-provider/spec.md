# embedding-provider Specification

## Purpose
为相似度检测提供可切换的向量嵌入来源：默认本机模型，允许用户显式配置远程 OpenAI 兼容端点，并保证私有技能正文默认不离开本机。

## Requirements

### Requirement: 提供方选择与默认值

系统 SHALL 从 `~/.manage-skills/config.json` 的 `embedding.provider` 读取 `local` 或 `remote`；缺省为 `local`，远程提供方默认 `enabled: false`。

#### Scenario: 未配置 embedding

- **WHEN** 用户从未修改 `config.json`
- **THEN** 系统使用本机模型，不发起任何远程嵌入请求

#### Scenario: 配置远程但未启用

- **WHEN** `embedding.provider` 为 `remote` 但 `embedding.remote.enabled` 为 `false`
- **THEN** 系统仍使用本机模型，界面提示远程提供方未启用

### Requirement: 本机模型交付

系统 SHALL 把 int8 量化的本机嵌入模型随安装包分发，模型文件版本固定；运行时 MUST NOT 下载或替换模型。

#### Scenario: 离线首次使用

- **WHEN** 机器无网络连接且用户首次启用向量相似度
- **THEN** 本机模型可直接加载并完成嵌入，不出现下载请求

#### Scenario: 模型版本固定

- **WHEN** 应用升级但模型文件未变
- **THEN** 已存向量继续有效，不触发整库重算

### Requirement: 远程端点配置

系统 SHALL 支持 OpenAI 兼容的 `/v1/embeddings` 端点，配置项包含 `baseUrl`、`model`、`apiKeyRef`、可选 `headers` 与 `batchSize`；启用时用固定探针文本调用一次以记录维度。

#### Scenario: 配置 DashScope 兼容端点

- **WHEN** 用户填写 `baseUrl` 为 DashScope 兼容模式地址、`model` 为嵌入模型名
- **THEN** 系统按 OpenAI 兼容请求格式调用并成功取得向量

#### Scenario: 维度不一致

- **WHEN** 已存索引维度与本次探针返回维度不同
- **THEN** 系统拒绝混用，提示需要重建该提供方的索引

### Requirement: 隐私授权与外发范围

系统 SHALL 在启用远程提供方前展示一次确认，列明将外发的字段；默认只发送技能 `name + description`，正文仅在 `embedding.remote.sendBody` 显式开启后发送。

#### Scenario: 首次启用远程

- **WHEN** 用户勾选启用远程嵌入
- **THEN** 系统展示确认对话框，说明外发字段与端点地址，确认后才开始远程嵌入

#### Scenario: 默认不外发正文

- **WHEN** 远程提供方已启用但 `sendBody` 为 `false`
- **THEN** 请求体只包含技能名称与描述，不包含正文内容

#### Scenario: 本地服务例外

- **WHEN** `baseUrl` 指向 `localhost` 或 `127.0.0.1`
- **THEN** 系统不弹隐私确认，但仍在界面显示「外部嵌入：本地服务」标识

### Requirement: 密钥存储

系统 SHALL 把远程端点的 API Key 存放在操作系统凭据管理器，`config.json` 只保存引用名；无桌面环境时允许从环境变量读取。

#### Scenario: 保存密钥

- **WHEN** 用户输入 API Key 并保存
- **THEN** 密钥写入 Windows 凭据管理器，`config.json` 中只出现 `apiKeyRef`

#### Scenario: 拒绝明文

- **WHEN** `config.json` 中出现明文字段 `apiKey`
- **THEN** 系统忽略该字段并在界面提示改用凭据管理器

### Requirement: 向量索引与增量

系统 SHALL 以技能内容 hash 为键增量计算向量，写入 `~/.manage-skills/vectors/<provider>-<model>-<dim>.jsonl`；hash 未变的技能 MUST NOT 重新嵌入。

#### Scenario: 内容未变

- **WHEN** 再次执行相似度检测且技能内容 hash 未变化
- **THEN** 直接复用已存向量，不调用嵌入提供方

#### Scenario: 切换提供方

- **WHEN** 用户从本机模型切换到远程提供方
- **THEN** 系统使用独立的索引文件，不复用本地向量；切回时若模型与维度未变可复用旧索引

### Requirement: 单一激活提供方

系统 SHALL 在任意时刻只使用一个激活的嵌入提供方；本机向量与远程向量 MUST NOT 混入同一候选计算。

#### Scenario: 远程启用后的候选

- **WHEN** 远程提供方处于启用状态
- **THEN** 相似度候选只使用远程向量，本机向量不参与

#### Scenario: 远程关闭后回退

- **WHEN** 用户关闭远程提供方
- **THEN** 系统切回本机向量，并复用此前已存的本机索引

### Requirement: 远程故障处理

系统 SHALL 在远程端点不可达或返回错误时只使用词法结果，在界面标红并显示错误；MUST NOT 静默回退本机向量。

#### Scenario: 远程超时

- **WHEN** 远程嵌入请求超时
- **THEN** 本次相似度检测只输出词法结果，界面标注向量信号不可用及原因

#### Scenario: 远程返回维度错误

- **WHEN** 远程端点返回的向量维度与配置不一致
- **THEN** 系统停止远程嵌入，保留词法结果并提示重建索引

### Requirement: 远程端点格式与本机例外判定

系统 SHALL 用 URL 解析判定远程嵌入端点：仅接受 `http:`/`https:`；本机例外 MUST 严格为 `http:` 且 hostname 精确等于 `localhost`、`127.0.0.1` 或 `::1`；非本机端点 MUST 使用 `https:`；子串或前缀包含 `localhost`/`127.0.0.1` 的主机 MUST 不视为本机。枚举路由等其它协议与空 hostname MUST 被拒绝。

#### Scenario: 伪装本机主机

- **WHEN** `baseUrl` 为 `https://localhost.evil.example`、`https://localhost@evil.example` 或 `https://evil.example/?localhost`
- **THEN** 系统判定为非本机远程端点，启用时要求隐私确认

#### Scenario: IPv6 本机端点

- **WHEN** `baseUrl` 为 `http://[::1]:8080/v1`
- **THEN** 系统判定为本机服务，不弹隐私确认并显示本地服务标识

#### Scenario: 非本地明文 HTTP

- **WHEN** `baseUrl` 为非本机 `http://example.com/v1`
- **THEN** 系统拒绝保存并提示非本机端点必须使用 HTTPS

### Requirement: 远程端点变更重新确认

系统 SHALL 在远程嵌入已启用且用户保存了不同的规范化外部端点时再次展示隐私确认；规范化后相同的端点 MUST NOT 重复确认；用户取消确认 MUST NOT 写入配置；关闭远程嵌入 MUST 直接保存。

#### Scenario: 已启用后切换外部端点

- **WHEN** 远程嵌入已对 `https://a.example/v1` 启用，用户把 `baseUrl` 改为 `https://b.example/v1` 并保存
- **THEN** 系统展示隐私确认，确认后才写入新端点，取消则保留旧配置

#### Scenario: 相同端点重复保存

- **WHEN** 已启用端点 `https://a.example/v1/` 的尾部斜杠被规范化后仍相同
- **THEN** 保存直接成功，不重复弹出确认
