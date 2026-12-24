## ADDED Requirements

### Requirement: 评测 JSON 输出纯净

`eval` 命令在 `--json` 模式下 MUST 只向标准输出写入单个合法 JSON 文档；预计调用、临时目录、进度等人类提示 SHALL 输出到标准错误，且不得在 JSON 之后继续向标准输出追加文本。

#### Scenario: eval --json 可被直接解析
- **WHEN** 用户执行 `manage-skills eval --json` 并重定向 stdout
- **THEN** stdout 全量内容可被 `JSON.parse` 解析，进度文本只出现在 stderr

#### Scenario: 非 JSON 模式保持可读
- **WHEN** 用户未传 `--json`
- **THEN** 现有进度提示与结果输出保持人类可读

### Requirement: 评测测试超时稳定

测试配置 SHALL 提供合理的默认 `testTimeout`；依赖真实子进程的 runner 测试 MUST 显式设置与其内部超时相匹配的测试级超时，避免在并发负载下偶发误报超时。

#### Scenario: 并发运行全量测试
- **WHEN** 在默认并发配置下运行全量 vitest 测试
- **THEN** 真实子进程 runner 测试在默认超时内稳定通过，不因内部超时与测试超时倒挂失败
