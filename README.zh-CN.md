# manage-skills

> 跨 Agent 的本地技能资产管理 CLI：盘点、分类、去重、冲突检测与 hub 同步。
> Audit, organize and sync your agent skills — across Claude Code, Cursor, Codex and Hermes.

[English README](./README.md)

你的技能目录已经乱成一锅粥：`~/.claude/skills`、`~/.cursor/skills`、`~/.codex/skills`
里堆着几百个来历不一的 `SKILL.md`——互相重复、版本漂移、没有分类，却没有任何工具
能告诉你到底拥有什么。

**manage-skills** 是一个本地优先、默认只读的 CLI，治理你**已经拥有的**技能存量
（不是又一个安装器）：

- 🔍 **盘点扫描**——自动探测所有 agent 实例全量清点，WSL + Windows/macOS/Linux 跨 OS 支持
- 🏷️ **分类管理**——通过 sidecar 索引打标分类；除非显式开启，绝不改动你的源文件
- 🩺 **审计检测**——同名不同内容（drift）、同内容不同名（dup）、坏 frontmatter、导致技能静默加载失败的重名冲突
- 🕘 **版本历史**——每次内容变化都记录全文快照；`history` 时间线、显式 `version bump` 带变更说明、`version-drift` 审计
- 🧪 **效果评测**——固定用例回放前后两个版本，规则或 rubric 判定，给出「优化有效 / 变差 / 无显著差异」及成本对比
- 🌐 **中文译文**——为英文技能补充中文名称与描述，桌面端优先展示中文，原文始终保留
- 🖥️ **桌面端**——概览、资源目录、技能对比、相似组审查、主题分布、审计汇总、版本历史、同步工作区、备份管理、hub 差异报告与中文译文导入/导出；支持浅色/深色/跟随系统主题
- 📊 **diff 报告**——与权威库（本地目录或 git 仓库）做 hub-and-spoke 对比，输出 markdown + JSON，可进 CI

## 版本历史

```bash
npx manage-skills scan                       # 检测到变化时自动记录新版本
npx manage-skills history show pdf-toolkit   # 查看单个技能的时间线
npx manage-skills version bump pdf-toolkit --kind patch --note "调整触发词"
```

历史与快照都保存在 `~/.manage-skills`；`scan` 与 `history` 不修改任何技能源文件。
详见 [docs/history.md](./docs/history.md)。

## 效果评测

```bash
npx manage-skills eval compare pdf-toolkit              # 最近两版，每版每条用例 3 次
npx manage-skills eval compare pdf-toolkit --runs 1 --yes
```

用例放在 `<技能目录>/evals/cases.json`；通过率差值 ≥10 个百分点判「优化有效 / 变差」。
详见 [docs/eval.md](./docs/eval.md)。

## 中文译文

```bash
npx manage-skills translate export --out pending.json   # 导出待翻译技能（名称/描述/hash）
npx manage-skills translate import translated.json      # 回填译文
```

译文保存在 `~/.manage-skills/translations.json`，按技能路径与内容 hash 关联，技能内容变化后旧译文自动视为过期。
桌面端启动或点击「扫描刷新」后读取译文，在卡片与详情中优先显示中文，原文仍保留在详情与悬浮提示中；
「设置 → 中文译文」可直接导出待翻译清单、导入译文。
详见 [docs/translate.md](./docs/translate.md)。

## 源仓库与目标库

```bash
npx manage-skills source add <git-url> --confirm   # 首次接入并确认
npx manage-skills source list                      # 查看拉取状态
npx manage-skills source pull [source-id]          # 手动快进拉取
npx manage-skills source review <source-id> --confirm [--skip <目录>]
npx manage-skills source remove <source-id>
npx manage-skills target set <git-url> [--path <目录>]
npx manage-skills promote <技能名> [--path <SKILL.md>]
npx manage-skills target status
```

- 源仓库只读，按 URL 缓存到 `~/.manage-skills/cache/sources/<source-id>/`，不会写入 Agent 目录。
- 上游新增或修改的技能标 `unreviewed`，未审技能不会进入任何同步计划；`source review` 按技能展示文件变更，可跳过个别技能。
- `promote` 只把已审技能写入目标仓库本地 clone 的 `kept/`，同名不同来源追加 `--<source-id>`；工具**不**执行 commit / push。
- 配置写在 `~/.manage-skills/config.json` 的 `sources` 与 `targetRepo`，状态写在 `sources-state.json`。

## 扫描范围、链接与生成物

除内置的 `~/.claude/skills`、`~/.cursor/skills`、`~/.codex/skills`、`~/.hermes/skills` 外，可在 `~/.manage-skills/config.json` 的 `scanRoots` 追加共享目录（必须写绝对路径，不支持 `~`）：

```json
{
  "scanRoots": [
    { "path": "C:\\Users\\<用户名>\\.agents\\skills", "agent": "custom", "label": "共享技能目录（Codex/Cursor）" }
  ]
}
```

- 桌面端「添加扫描根」会把目录同时写入 `config.json` 和桌面授权文件，重启后桌面端与 CLI 都扫描该目录。
- 指向目录的符号链接会被跟随，索引记录 `link` 与 `linkTarget`；同一真实路径只收录一次，链接环会安全终止。
- 名为 `.skills` 的目录会被跳过（Magpie 路由包内的副本不计入技能总数）。
- Magpie 生成的 `magpie-skills` 路由索引仍显示在技能列表，但不参与审计计数与相似度计算。

## 备份清理

每次执行同步会在 `~/.manage-skills/backups/<时间戳>/` 写入完整备份，默认不自动删除：

```bash
npx manage-skills backup prune --keep 50 --dry-run   # 先看将删除哪些
npx manage-skills backup prune --keep 50             # 保留最近 50 份
```

## 向量相似度

```bash
npx manage-skills embedding status     # 查看提供方、模型、向量文件
npx manage-skills embedding rebuild    # 按内容 hash 增量重建向量索引
npx manage-skills audit --embedding off # 本次只用词法
```

- 默认使用本机模型 `bge-small-zh-v1.5`（int8，512 维，约 23MB）；克隆仓库后先执行 `npm run model:fetch && npm run model:prepare`，模型会放到 `~/.manage-skills/models` / 仓库 `models/` / CLI `dist/models/`，不进入 git。
- 本机模型未就绪时自动退回词法，不影响审计。
- 可选远程 OpenAI 兼容端点（`embedding.provider = "remote"`，默认关闭）：默认只发送技能名称与描述，正文需显式开启；API Key 在桌面端保存到 Windows 凭据管理器，CLI 读取 `MANAGE_SKILLS_EMBEDDING_API_KEY`。桌面渲染层 CSP 仅允许本机回环连接，外部远程端点当前仅供 CLI 使用。
- 向量候选与词法候选取并集；相似组同时展示词法分与向量分，仅向量命中的放在「语义相近」分区，默认排序仍按词法分。默认余弦阈值 0.92。
- 向量索引在 `~/.manage-skills/vectors/<provider>-<model>-<dim>.jsonl`，按模型与维度隔离，换模型需重建。

## 桌面端更新

桌面端「设置 → 软件更新」可检查 GitHub Releases 上的新版本，确认后自动下载签名安装包、安装并重启；开发模式与无发布版本时不会误报。首个带更新能力的版本仍需手工安装。发布与密钥配置见 [docs/release.md](./docs/release.md)。

桌面端安装包目前仅提供 Windows（NSIS）；技能扫描本身支持 macOS/Linux，但桌面应用尚未提供对应安装包。面向使用者的完整图文说明见 [docs/manual.md](./docs/manual.md)，开发向的实现说明见 [docs/desktop.md](./docs/desktop.md)。

## 隐私承诺

100% 纯本地、零遥测。CLI 不发起网络请求（hub 为远程 git 仓库时仅走你本机的
git 凭据；远程向量端点需显式配置）。桌面端默认不联网，以下两种情况除外：
你配置了 git 源（启动后与每小时按到期时间自动拉取，仅访问你配置的源），
或你主动点击「检查更新」。`msk eval` 会显式拉起你本机的 agent CLI，由该 CLI 访问模型。
报告默认脱敏——不打印技能正文，除非显式传 `--full`。

## 项目状态

✅ **核心引擎、CLI 与桌面端均已可用。**

- 引擎（`src/packages/core`）：盘点扫描、分类、审计、hub diff——477 个测试（48 个文件），核心引擎行覆盖率 94%；全仓 691 个测试（88 个文件）
- CLI：0.1.0 已发布到 npm（`latest`），`npx manage-skills` 可直接使用；全局安装后也可用 `msk` 短命令。发布包通过「干净目录安装后实际运行」烟测
- 桌面端（Tauri + React）：Windows v0.2.3 已发布，支持浅色/深色/跟随系统主题、概览首页、资源目录、技能对比、相似组审查、主题分布、审计汇总、版本历史、同步工作区、备份管理、差异报告与中文译文导入/导出，见 GitHub Releases 与 [docs/desktop.md](./docs/desktop.md)

发布前质量门禁：`npm run typecheck && npm run test:coverage && npm run lint && npm run test:rust && npm run smoke:pack`；CI 在 push / pull request 时自动执行同一组检查，并额外运行桌面端 Rust crate 的 `cargo check`/`cargo test`。

## License

MIT © 2026 yanwujun
