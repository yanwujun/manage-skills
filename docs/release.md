# 桌面端发布与自动更新

桌面端从 GitHub Releases 获取更新：CI 在推送 `v*` 标签时构建 Windows NSIS 安装包、签名更新包与 `latest.json`，应用内「设置 → 软件更新」据此检查、下载、验签并安装。

## 前置条件

- 本机：Node.js ≥ 20、Rust stable、仓库已 `npm ci`。
- 仓库 Secrets：`TAURI_SIGNING_PRIVATE_KEY`（私钥文件全文）与 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`。
- 私钥与密码只保存在本地离线备份和 GitHub Secrets，**不得**提交到仓库。

## 签名密钥

只需生成一次。丢失私钥或密码后，已安装的旧版本将无法再接收更新，只能让用户手工安装新包。

```powershell
# 生成密钥对（交互输入密码，或使用 -p 指定）
npx tauri signer generate -w "$env:USERPROFILE\manage-skills-updater.key"

# 查看公钥，写入 src/apps/desktop/src-tauri/tauri.conf.json 的 plugins.updater.pubkey
Get-Content "$env:USERPROFILE\manage-skills-updater.key.pub"
```

在 GitHub 仓库 **Settings → Secrets and variables → Actions** 新建：

| Secret | 值 |
|---|---|
| `TAURI_SIGNING_PRIVATE_KEY` | 私钥文件的完整内容 |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | 生成密钥时设置的密码 |

## 发布新版本

1. 新增发布说明 `docs/release-notes/v<version>.md`（文件名必须与即将推送的标签一致，工作流会校验并将内容同步到 Release 正文）。
2. 同步修改两处版本号（必须一致，CI 会校验）：
   - `src/apps/desktop/src-tauri/Cargo.toml` 的 `[package] version`
   - `src/apps/desktop/src-tauri/tauri.conf.json` 的 `version`
3. 本地校验：

   ```powershell
   npm run check:desktop-version
   ```

4. 提交并打标签推送：

   ```powershell
   git add -A
   git commit -m "release: desktop v0.1.1"
   git tag v0.1.1
   git push origin main --tags
   ```

5. 在 GitHub Actions 查看 `release` 工作流；成功后对应 Release 的 Assets 应包含：
   - `manage-skills_<version>_x64-setup.exe`：NSIS 安装包（同时是更新包）
   - `manage-skills_<version>_x64-setup.exe.sig`：更新包签名
   - `latest.json`：更新清单（客户端检查入口）
   - Release 正文由工作流读取 `docs/release-notes/<tag>.md` 自动写入。
6. 打开应用「设置 → 软件更新 → 检查更新」验证发现新版本。

## 首个版本

自动更新只能从**已带 updater 的版本**开始生效。第一个包含本功能的版本（如 `v0.1.0`）需要用户手工下载安装；从下一个版本起可在应用内一键更新。

## 回滚

更新器只比较版本号，不会降级。需要回滚时：

- 发布一个**更高版本号**、内容为旧版本代码的 Release；或
- 指导用户手工安装旧版安装包。

不要删除或覆盖已发布 Release 中的 `latest.json`，否则客户端会认为没有可更新版本。

## 常见问题

| 现象 | 原因与处理 |
|---|---|
| 检查更新提示「已是最新版本」但 GitHub 有新 Release | `latest.json` 未生成或不可公开访问；确认 Release 非 draft/prerelease 且包含 `latest.json` |
| 提示「更新包签名校验失败」 | `tauri.conf.json` 公钥与 CI 使用的私钥不匹配；恢复配对或更换公钥后发布新版本 |
| CI 在「Check desktop version consistency」失败 | `Cargo.toml` 与 `tauri.conf.json` 版本号不一致，同步后重新打标签 |
| CI 在「Check release notes」失败 | 缺少与标签同名的 `docs/release-notes/<tag>.md`，补充发布说明后重新打标签 |
| 下载很慢或失败 | 访问 GitHub 网络不稳定；重试，或后续改用镜像端点（当前未实现） |
| 开发模式看不到检查按钮可用 | `tauri dev` 下更新被禁用，属预期行为 |

## 本地构建验证

```powershell
$env:TAURI_SIGNING_PRIVATE_KEY = Get-Content "$env:USERPROFILE\manage-skills-updater.key" -Raw
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = "<密码>"
cd src/apps/desktop
npx tauri build
```

构建产物位于 `src/apps/desktop/src-tauri/target/release/bundle/`，其中 `nsis/` 下应出现安装包与 `.sig` 文件。`latest.json` 由 GitHub Actions 中的 `tauri-action` 在发布时生成，本地构建不会产出。