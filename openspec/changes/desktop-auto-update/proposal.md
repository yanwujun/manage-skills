# Proposal

## Why

桌面端目前只能手动下载新安装包覆盖安装，用户无法在应用内获知是否有新版本。需要提供「点击更新 → 自动从 GitHub 获取新版本 → 安装并重启」的闭环，让已安装用户以最低成本跟进修复与新功能。

## What Changes

- 桌面端设置页新增「软件更新」区块：展示当前版本，提供「检查更新」按钮；有新版时展示版本号与发布说明，点击「立即更新」自动下载、安装并重启应用。
- 更新源为 GitHub Releases（本仓库 `yanwujun/manage-skills`）发布的最新版本；下载的是 CI 构建并签名的安装包，用户机器无需 git / Node / Rust，不拉取源码到本地。
- 引入 Tauri 官方 updater 插件（`tauri-plugin-updater`）：检查、下载、签名校验、安装均经插件完成；更新包必须通过内置公钥验签，拒绝未签名或被篡改的包。
- 新增 GitHub Actions 发布流水线：推送 `v*` 标签时构建 Windows NSIS 安装包与 updater 产物（含 `latest.json`），上传到对应 GitHub Release。
- 更新失败（网络、验签、安装）不破坏当前安装，界面展示可读错误并允许重试；检查更新失败不阻塞应用其他功能。
- 明确不支持：从源码目录 `git pull` 后本地重编译；增量/灰度通道；非 Windows 平台（当前打包目标仅 NSIS）。

## Capabilities

### New Capabilities

- `app-update`: 桌面端版本检查、下载、验签、安装与重启的完整更新流程，以及其错误与版本展示行为。

### Modified Capabilities

- `desktop-settings`: 设置页新增「软件更新」区块，展示当前版本与更新操作入口。

## Impact

- `src/apps/desktop/src-tauri/Cargo.toml`：新增 `tauri-plugin-updater` 依赖。
- `src/apps/desktop/src-tauri/src/main.rs`：注册 updater 插件。
- `src/apps/desktop/src-tauri/tauri.conf.json`：新增 `plugins.updater`（endpoint + 公钥）与 `bundle.createUpdaterArtifacts`。
- `src/apps/desktop/src-tauri/capabilities/default.json`：新增 updater 权限。
- `src/apps/desktop/package.json`：新增 `@tauri-apps/plugin-updater`。
- `src/apps/desktop/src/features/settings/SettingsView.tsx`：挂载更新区块。
- 新增 `src/apps/desktop/src/features/update/`：检查/下载/安装状态机与界面组件。
- 新增 `.github/workflows/release.yml`：标签触发的构建与发布流水线。
- 仓库 Secrets：`TAURI_SIGNING_PRIVATE_KEY`、`TAURI_SIGNING_PRIVATE_KEY_PASSWORD`（私钥不入库）。
- 文档：README / 中文 README 补充发布与更新说明。