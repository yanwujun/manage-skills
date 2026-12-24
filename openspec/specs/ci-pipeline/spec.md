# ci-pipeline Specification

## Purpose

为仓库的持续集成与发布流水线建立供应链与权限安全基线，确保工作流引用可复现、令牌权限最小，并在 CI 中校验桌面 Rust 主程序。

## Requirements

### Requirement: GitHub Actions 引用固定与权限最小

CI 与发布工作流 SHALL 将所有第三方 Action 固定到完整提交 SHA；每个工作流/job MUST 显式声明最小 `permissions`，发布流程仅在确需上传产物或创建 Release 的 job 授予 `contents: write`。工作流 MUST 在 Linux CI 中完成桌面 Rust 主程序的编译检查/测试，覆盖 `main.rs` 而非仅测试独立策略模块。

#### Scenario: 工作流不接受可变标签

- **WHEN** 检查 `.github/workflows/*.yml` 中的 `uses:`
- **THEN** 第三方 Action 均引用完整 40 位 SHA，并在同行注释保留可读版本号

#### Scenario: 默认权限只读

- **WHEN** 检查 CI 工作流顶层与各 job 的 `permissions`
- **THEN** 默认为只读或最小集合，写权限仅出现在发布 job 且范围受控

#### Scenario: CI 编译桌面主程序

- **WHEN** CI 执行 Rust 检查
- **THEN** 桌面 crate 主程序（含 `main.rs` 与命令模块）通过 `cargo check`/测试，缺少依赖时给出明确失败而非跳过
