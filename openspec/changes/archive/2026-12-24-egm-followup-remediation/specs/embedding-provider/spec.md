## ADDED Requirements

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
