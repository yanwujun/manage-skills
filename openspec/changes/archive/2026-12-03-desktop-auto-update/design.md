# Design

## Context

桌面端为 Tauri 2 + React，打包目标只有 Windows NSIS（`installMode: currentUser`），当前版本号同时写在 `src/apps/desktop/src-tauri/Cargo.toml` 与 `tauri.conf.json`，设置页通过 `env!("CARGO_PKG_VERSION")` 展示版本。仓库托管在 GitHub（`yanwujun/manage-skills`），目前没有任何 CI 工作流，也没有签名与发布产物。

## Goals / Non-Goals

**Goals:**

- 用 Tauri 官方 updater 插件完成检查、下载、验签、安装、重启。
- 建立可重复的 GitHub Actions 发布流水线，产出签名更新包与更新清单。
- 在设置页提供最小可用的更新界面与状态反馈。

**Non-Goals:**

- 不从源码目录 `git pull` 或在本机重新编译。
- 不做灰度、分渠道、强制更新或静默后台自动更新。
- 不覆盖 macOS / Linux 打包（当前仅 NSIS）。
- 不引入自建更新服务器或镜像加速。

## Decisions

### 决策 1：使用 Tauri 官方 updater 插件

使用 `tauri-plugin-updater`（Rust）与 `@tauri-apps/plugin-updater`（前端）。插件负责获取 `latest.json`、下载、Ed25519 验签、调用平台安装器；自研需要自行实现签名校验与安装器拉起，安全风险与维护成本都更高。

替代方案：GitHub API 查 release + 前端下载 + 手工执行安装包。放弃，因为缺少签名校验链路且安装行为不可控。

### 决策 2：更新源为 GitHub Releases 的更新清单

更新端点固定为：

```
https://github.com/yanwujun/manage-skills/releases/latest/download/latest.json
```

`latest.json` 由 `tauri-action` 在发布时生成，包含各平台更新包地址与签名。客户端只信任内置公钥，不信任清单本身。

替代方案：GitHub REST API `/releases/latest`。放弃：受未认证限流影响，且不提供签名清单。

补充：清单返回 404 视为「尚无发布版本」，按「已是最新」处理，不报错误；只有网络错误、5xx 或清单格式非法才进入失败态。

### 决策 3：更新内容是构建产物，不是源码

用户机器不安装 git / Node / Rust，更新包是 CI 构建并签名的 NSIS 安装器。这与需求原话「拉取 GitHub 上代码」的差异在 proposal 中已明确：源码在 CI 侧拉取并构建，客户端拉取的是发布产物。

### 决策 4：前端状态机与组件边界

新增 `features/update/`：

- `service.ts`：封装 `check()` 与 `downloadAndInstall()`，把插件错误翻译为中文可读信息；开发模式（`import.meta.env.DEV`）下直接返回「开发模式不检查更新」。
- `UpdateSection.tsx`：状态机 `idle → checking → (up-to-date | available) → downloading(progress) → installing → done/error`，按钮按状态禁用，失败回到可重试态。
- 在 `SettingsView.tsx` 的「基本信息」区块之后挂载，不改动现有设置项。

安装完成后调用 process 插件的 `relaunch()` 兜底；Windows NSIS 安装器通常自行重启，两者幂等。

### 决策 5：发布流水线与签名

新增 `.github/workflows/release.yml`：

- 触发：推送 `v*` 标签（`v0.1.0` 形式）。
- 运行环境：`windows-latest`，`actions/checkout`、`actions/setup-node@v4`（Node 20）、`npm ci`。
- 构建：`tauri-apps/tauri-action`，上传 NSIS 安装包、`.sig` 更新包与 `latest.json`，创建**正式**（非 draft）Release。
- 签名密钥：`TAURI_SIGNING_PRIVATE_KEY`、`TAURI_SIGNING_PRIVATE_KEY_PASSWORD` 存入 GitHub Secrets；公钥写入 `tauri.conf.json` 的 `plugins.updater.pubkey`。
- `bundle.createUpdaterArtifacts: true` 才会产出更新包与签名。

替代方案：本地构建后手工上传。放弃：易漏产物、签名与版本难以复现。

### 决策 6：版本号单一来源约束

`tauri.conf.json` 的 `version` 决定 updater 比较基准，`Cargo.toml` 的 `version` 决定设置页展示值。发布任务要求两者同步；CI 在构建前校验两者相等，不一致直接失败。

替代方案：运行时只读 `tauri.conf.json`（通过 `getVersion()`）。可行，但当前 `app_paths` 已用 Cargo 版本，保持现状并加校验更省改动。

### 决策 7：权限最小化

`capabilities/default.json` 仅增加 `updater:default` 与 `process:default`；不开放 shell、HTTP 等额外权限。

## Risks / Trade-offs

- [首个版本无法自更新] → 首个带 updater 的版本仍需手工安装；从第二个版本起生效，文档注明。
- [签名私钥丢失或泄露] → 私钥丢失则无法再发布可被旧客户端信任的更新；泄露则可能被投毒。私钥只存 GitHub Secrets 并离线备份；轮换公钥需要随新版本发布。
- [国内访问 GitHub 不稳定] → 下载可能慢或失败。界面提供明确错误与重试；后续可换镜像端点，本期不做。
- [SmartScreen 提示] → updater 签名不是 Authenticode 代码签名，Windows 仍可能提示未知发布者。文档说明；后续可加代码签名证书。
- [版本号漂移] → Cargo 与 tauri.conf 不一致会导致「永远提示有更新」。CI 校验 + 发布清单固定步骤规避。
- [安装失败导致不可用] → NSIS currentUser 安装失败时旧版本仍保留；界面提示后用户可继续使用旧版本。
- [回滚困难] → updater 只向前比较版本。回滚需发布一个更高的版本号携带旧代码，或让用户手工安装旧包；文档注明。
- [开发模式误触发] → `tauri dev` 下禁用更新入口，避免把开发构建当成发布版本比较。

## Migration Plan

1. 生成签名密钥对：`npm run tauri signer generate`，公钥写入 `tauri.conf.json`，私钥与密码写入 GitHub Secrets 并离线备份。
2. 完成插件接入与界面，版本提升到 `0.1.0`（Cargo、tauri.conf 同步）。
3. 推送 `v0.1.0` 标签，确认 Release 含 NSIS 安装包、`.sig` 与 `latest.json`。
4. 用户手工安装 0.1.0；再发 `v0.1.1` 验证应用内检查、下载、安装与重启闭环。
5. 回滚：发布更高版本号携带上一版本代码，或指导用户手工安装旧包。

## Open Questions

无。