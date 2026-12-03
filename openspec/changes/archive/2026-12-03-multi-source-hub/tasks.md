# Tasks

## 1. 配置、类型与状态存储

- [x] 1.1 在 `src/packages/core/src/types/index.ts` 为 `ManageSkillsConfig` 增加 `sources` 与 `targetRepo` 类型，并为 `SkillRecord` 增加 `origin`、`sourceId`、`sourceUrl`、`unreviewed`、`reviewedHash`、`license` 可选字段；运行 `npm run typecheck` 确认无类型错误
- [x] 1.2 在 `src/packages/core/src/storage/config-store.ts` 实现 `getSourcesConfig`、`getTargetRepoConfig` 与对应的原子更新函数，保留其它字段；新增单元测试覆盖缺省值、非法 URL、部分字段缺失，`npm test -- config-store` 通过
- [x] 1.3 新建 `src/packages/core/src/storage/sources-state-store.ts`，读写 `~/.manage-skills/sources-state.json`，按 D3 结构保存源级与技能级 `reviewedCommit`；新增单测覆盖首次创建、损坏文件拒绝覆盖、跳过技能后基准不丢，`npm test -- sources-state` 通过

## 2. 源仓库拉取与扫描

- [x] 2.1 在 `src/packages/core/src/core/source.ts` 实现 URL 归一化与 source-id 生成（D1）；单测覆盖尾部斜杠、`.git` 后缀、大小写与显式 id，`npm test -- source-id` 通过
- [x] 2.2 扩展 `GitRunner` 为 `SourceGitRunner`，新增 `head` 与 `diffNames`；在 `src/apps/cli/src/io/git.ts` 用 `execFile` 固定参数实现 clone（不带 `--depth`）、`pull --ff-only`、`rev-parse HEAD`、`diff --name-only`；单测或集成测试在临时 bare 仓库上验证，`npm test -- hub-git` 通过
- [x] 2.3 在 `src/packages/core/src/core/source.ts` 实现源仓库递归扫描：忽略 `.git`/`node_modules`/`dist`/`vendor`、不跟随符号链接、单文件 >2MB 跳过并记录告警、单源上限 1000（可配置）；单测覆盖忽略目录、符号链接越界、上限截断，`npm test -- source-scan` 通过
- [x] 2.4 实现技能目录内容 hash（全部文件按路径排序后拼接 sha256，D4）；单测覆盖仅附属脚本变化、空目录、文件删除，`npm test -- source-hash` 通过

## 3. 审阅状态与索引合并

- [x] 3.1 在 `src/packages/core/src/core/scan.ts` 或新模块中实现源记录合并：源技能 id 为 `source:<sourceId>:<相对路径>`，写入 `origin`、`sourceId`、`sourceUrl`，按当前 hash 与 `reviewedHash` 计算 `unreviewed`；单测覆盖新增、修改、未变化、源移除后 `stale`，`npm test -- source-index` 通过
- [x] 3.2 修改 `refreshIndex`/`mergeScan` 流程，确保重复扫描保留 `unreviewed`、`reviewedHash` 与 `tagState`；新增回归测试模拟「扫描两次」，`npm test -- index-store` 通过
- [x] 3.3 实现按源审阅数据生成：用 `git diff --name-only <reviewedCommit> HEAD` 映射到技能目录，产出新增/修改/删除与文件列表（D3）；单测覆盖仅附属文件变化、技能重命名、跳过技能后再次拉取，`npm test -- source-review` 通过

## 4. 同步门与 CLI 命令

- [x] 4.1 在 `src/packages/core/src/core/sync.ts` 的 `buildSyncPlan` 过滤 `origin === 'source'` 与 `unreviewed === true`，并在预演摘要输出被排除数量；单测覆盖两类排除与审阅后可入计划，`npm test -- sync-plan` 通过
- [x] 4.2 在 `src/apps/cli/src/commands/source.ts` 实现 `source add|list|pull|review|remove`，`source add` 输出首次接入摘要并等待 `--confirm`；集成测试在临时 git 仓库上跑完整流程，`npm test -- cli-source` 通过
- [x] 4.3 在 `src/apps/cli/src/commands/promote.ts` 与 `target.ts` 实现 `promote <skill>`、`target set`、`target status`；集成测试验证只允许已审技能、目标路径与未提交清单输出，`npm test -- cli-promote` 通过
- [x] 4.4 更新 `README.md`/`README.zh-CN.md` 的源仓库、审阅、提升与目标仓库章节，按文档中的命令实际执行一遍确认可复现

## 5. 目标仓库提升

- [x] 5.1 在 `src/packages/core/src/core/promotion.ts` 实现目标 clone 解析与按需克隆（D9）；单测覆盖默认路径、自定义路径、已存在目录复用，`npm test -- promotion-clone` 通过
- [x] 5.2 实现提升复制：递归复制技能目录全部文件、保留空目录、不跟随符号链接；写入临时目录后校验再替换，旧目录先移入 `backups/promote-<timestamp>/`；单测覆盖带脚本技能、中断后无半截目录，`npm test -- promotion-copy` 通过
- [x] 5.3 实现 `promotions.json` 台账与同名冲突规则：同来源覆盖、不同来源追加 `--<source-id>`、无台账按冲突处理；单测覆盖三种冲突场景，`npm test -- promotion-conflict` 通过
- [x] 5.4 实现提升前置校验与结果输出：拒绝 `unreviewed` 与 `stale`、记录来源 URL/source-id/LICENSE、只写 `kept/`、输出未提交文件数与建议命令；单测覆盖拒绝路径与写入范围，`npm test -- promotion-guard` 通过

## 6. 桌面端集成

- [x] 6.1 在 `src/apps/desktop/src-tauri/src/main.rs` 新增 `git_source_clone`、`git_source_pull`、`git_source_head`、`git_source_diff` 与 `copy_dir` 命令，路径限定 `~/.manage-skills/`，固定子命令不经 shell；扩展现有 Rust 路径策略测试，`npm run test:rust` 通过
- [x] 6.2 在 `src/apps/desktop/src/features/settings/SettingsView.tsx` 增加源列表、添加/移除、首次接入确认、目标仓库配置、拉取状态与「立即拉取」；用组件测试或手动冒烟覆盖添加源、取消确认、移除源，`npm test -- desktop-settings` 通过
- [x] 6.3 新建源审阅视图：按源列出变更技能与文件级 diff，支持勾选跳过与确认写回；手动冒烟验证跳过技能在下次拉取后仍显示未审，记录结果到任务备注
- [x] 6.4 在桌面端实现启动检查与每小时复查的到期拉取调度（D6），后台执行不阻塞浏览；手动冒烟把 `lastSuccessAt` 回拨 25 小时后重启，确认触发拉取
- [x] 6.5 在技能卡片与详情接入来源标签、`unreviewed` 标记与按来源筛选；组件测试覆盖来源显示与筛选，`npm test -- resource-catalog` 通过

## 7. 集成与兼容性验证

- [x] 7.1 用两个本地临时 git 仓库跑端到端：添加源 → 首次确认 → 上游新增技能 → 拉取标未审 → 审阅确认 → 提升到目标 clone → 生成同步计划；确认未审技能从未进入计划，记录命令与输出
- [x] 7.2 用旧版 `config.json` 与 `index.json` 启动 CLI 与桌面端，确认无迁移即可运行、旧 `diff --hub` 行为不变；记录验证结果
- [x] 7.3 验证失败隔离：让一个源不可达，确认其他源正常拉取、索引保留旧内容、界面逐源显示错误；记录验证结果

## Workflow follow-up

- 完成评审后按项目流程归档 change。
- 归档前确认 `openspec validate multi-source-hub` 通过。