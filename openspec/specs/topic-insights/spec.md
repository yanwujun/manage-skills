# topic-insights Specification

## Purpose
TBD - created by archiving change 2026-12-09-similar-compare-and-topic-insights. Update Purpose after archive.

## Requirements

### Requirement: 主题词提取

系统 SHALL 从技能、指令与记忆正文中提取主题词，并按词频聚合；中文优先使用运行时 ICU 分词，不可用时回退 2-gram。

#### Scenario: 提取范围

- **WHEN** 用户进入主题分布视图
- **THEN** 系统读取状态正常的技能（名称、描述与正文）、指令类与记忆类只读资源，跳过 invalid / stale 技能

#### Scenario: 文本清洗

- **WHEN** 文档包含代码块、行内代码或 URL
- **THEN** 这些片段不参与词频统计

#### Scenario: 停用词与低频词

- **WHEN** 某个词属于中英文停用词表（含常见英文虚词与中文样板词）或总出现次数低于阈值
- **THEN** 该词不出现在词云与高频词列表中

#### Scenario: 忽略无效词

- **WHEN** 用户在词条详情中点击「忽略此词」
- **THEN** 该词立即从词云与高频词中移除，并写入 `~/.manage-skills/insight-stopwords.json`；下次启动仍生效

#### Scenario: 恢复忽略词

- **WHEN** 用户在「已忽略 N 个词」中展开管理并删除某个词
- **THEN** 该词重新参与统计，写回忽略词表

#### Scenario: 忽略词表不可写

- **WHEN** 忽略词表写入失败（如演示模式或权限不足）
- **THEN** 本次会话内忽略仍生效，并提示保存失败

#### Scenario: 长文档抑制

- **WHEN** 单个文档内同一个词出现多次
- **THEN** 该文档对同一个词最多贡献 5 次计数

### Requirement: 词云与文档下钻

系统 SHALL 以词云展示主题词，字号随词频缩放，并支持按资源类型与来源 Agent 过滤、点击词条查看相关文档。

#### Scenario: 过滤

- **WHEN** 用户切换「全部 / 技能 / 指令 / 记忆」或选择某个来源 Agent
- **THEN** 词云与文档列表按所选范围重新统计；已选 Agent 不再存在时回落到全部来源

#### Scenario: 查看相关文档

- **WHEN** 用户点击词云中的词或「高频词」标签
- **THEN** 系统列出包含该词的文档（最多前 100 个），可选择一条打开只读详情抽屉

#### Scenario: 读取失败

- **WHEN** 部分文件读取失败或超过 2 MB
- **THEN** 系统跳过这些文件并提示数量，其余文件正常统计

#### Scenario: 只读与缓存

- **WHEN** 用户切换过滤条件或重新进入视图
- **THEN** 系统优先复用按「范围 + Agent + 路径/修改时间」缓存的内存结果；「重新统计」清空缓存重新读取；不写入索引或任何技能文件

### Requirement: 主题洞察缓存命中恢复失败态

主题洞察从缓存加载结果时 SHALL 同步恢复缓存对应的失败信息（`failed`）；重新计算开始或成功时 MUST 清除旧失败状态，避免命中缓存后界面丢失错误提示或残留过期错误。

#### Scenario: 缓存命中保留失败提示

- **WHEN** 上一次主题洞察计算失败并带有错误信息，随后从缓存加载到对应结果
- **THEN** 界面恢复该失败提示，不静默消失

#### Scenario: 重新计算清除旧错误

- **WHEN** 用户重新计算并成功
- **THEN** 旧失败状态被清除，展示新结果
