# Tasks

## 1. 签名密钥与依赖接入

- [x] 1.1 生成 updater 签名密钥对（`npm run tauri signer generate`），记录公钥；确认私钥与密码只存 GitHub Secrets 与离线备份，仓库内 `git grep` 不到私钥内容
- [x] 1.2 在 `src/apps/desktop/src-tauri/Cargo.toml` 增加 `tauri-plugin-updater` 与 `tauri-plugin-process`，并在 `main.rs` 注册插件；验证 `cargo check --manifest-path src/apps/desktop/src-tauri/Cargo.toml` 通过
- [x] 1.3 在 `src/apps/desktop/package.json` 增加 `@tauri-apps/plugin-updater`、`@tauri-apps/plugin-process`，在 `capabilities/default.json` 增加 `updater:default`、`process:default`；验证 `npm install` 与 `npm run build -w @manage-skills/desktop` 通过

## 2. 更新服务与状态机

- [x] 2.1 新增 `src/apps/desktop/src/features/update/state.ts`：定义 `idle/checking/up-to-date/available/downloading/installing/error` 状态与迁移纯函数，404 映射为「无发布版本→已是最新」，开发模式返回不可用；验证新增单测覆盖全部迁移与错误分支并通过
- [x] 2.2 新增 `src/apps/desktop/src/features/update/service.ts`：包装 `check()` 与 `downloadAndInstall()`，把插件错误翻译为中文；验证单测用 mock 覆盖检查、下载进度、验签/安装失败
- [x] 2.3 新增 `src/apps/desktop/src/features/update/UpdateSection.tsx`：展示当前版本、检查按钮、版本/发布说明、下载进度与错误，进行中禁用按钮；验证 `npm run build -w @manage-skills/desktop` 通过并在 `tauri dev` 下手动走通各状态
- [x] 2.4 在 `SettingsView.tsx` 挂载更新区块；验证设置页渲染该区块且既有设置项无回归（手动检查 + 现有测试通过）

## 3. Tauri 更新配置

- [x] 3.1 在 `tauri.conf.json` 增加 `plugins.updater`（endpoint + 公钥）与 `bundle.createUpdaterArtifacts: true`；验证配置能被 Tauri 解析（`npm run tauri build -- --debug` 成功或仅因缺少签名密钥明确报错）
- [x] 3.2 新增版本一致性校验脚本（Cargo.toml 与 tauri.conf.json），接入 CI；验证两处一致时通过、手工改错一处时失败

## 4. 发布流水线

- [ ] 4.1 新增 `.github/workflows/release.yml`：`v*` 标签触发、windows-latest、Node 20、`npm ci`、`tauri-action` 发布 NSIS 安装包 + `.sig` + `latest.json`；验证 YAML 可解析，并用 `workflow_dispatch` 或临时 tag 在仓库 Actions 中跑通一次
- [x] 4.2 编写 `docs/release.md`：密钥生成与 Secrets 配置、版本号同步、打标签发布、回滚方式、首个版本需手工安装；验证文档中的命令按原样可执行

## 5. 集成验证

- [ ] 5.1 手工安装 `v0.1.0`，发布 `v0.1.1` 后在设置页完成检查→下载→安装→重启，确认重启后版本号为 0.1.1
- [ ] 5.2 断网、错误签名（临时替换清单地址或公钥）两种场景下确认界面报错且旧版本仍可用
- [x] 5.3 确认仓库与构建产物中无明文私钥、无未签名更新包，README/中文 README 补充更新入口说明

## Workflow follow-up

- 归档本变更前确认发布流水线已成功产出至少一个可被客户端发现的 Release。