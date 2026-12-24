## ADDED Requirements

### Requirement: 远程 hub 地址校验

系统 SHALL 仅在 hub 地址通过 git 地址校验时将其视为远程 hub 并调用 git；`ext::`、未知协议、前导 `-` 或含空白/控制字符的地址 MUST 被视为本地目录或直接报明确错误，MUST NOT 触发 git 命令。

#### Scenario: 非法远程地址不调用 git
- **WHEN** 用户传入 `ext::sh -c id` 或 `foo://host/repo` 作为 hub
- **THEN** 系统不调用 git，按本地目录不存在或非法地址返回明确错误
