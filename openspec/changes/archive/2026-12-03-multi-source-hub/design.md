# Design

## Context

现有 `resolveHub`（`src/packages/core/src/core/hub.ts`）只接受一个 hub，并把远程仓库克隆到固定的 `~/.manage-skills/cache/hub`；`GitRunner` 只有 `clone` 与 `pull`，且 `clone` 使用 `--depth 1`。索引由 `refreshIndex` 合并本机 Agent 扫描结果，条目没有来源或审阅状态字段。桌面端没有 git 能力，所有文件操作经受控 Tauri 命令完成，写入白名单限定在 `~/.manage-skills/` 与已授权根内的 `SKILL.md`。

## Goals / Non-Goals

**Goals:**

- 多个远程源按 URL 独立缓存、独立拉取、独立报错，源缓存只读。
- 上游变更可按技能审阅，未审技能不会进入任何 Agent 同步计划。
- 保留技能经显式动作进入目标权威仓库的本地 clone，由用户手动提交与推送。
- 旧配置与旧索引无需迁移即可继续使用。

**Non-Goals:**

- 不做全网爬取、仓库搜索或技能市场。
- 不自动合并、改写或删除技能正文。
- 不由工具执行 `git add`/`commit`/`push`，不保存目标仓库凭据。
- 不提供后台常驻进程或 Windows 计划任务。

## Decisions

### D1. 源身份与缓存目录

源 URL 先归一化（小写、去尾部 `/` 与 `.git`），source-id 取 `<仓库名 slug>-<sha256(归一化 URL) 前 8 位>`；`config.json` 可显式指定 `id` 覆盖。缓存路径 `~/.manage-skills/cache/sources/<source-id>/`。

理由：URL 变更产生新 id，避免把两个仓库混进同一缓存；slug 让目录可读。
备选：用数组下标或用户手填 id——下标不稳定，手填易冲突。

### D2. 源仓库使用完整 clone

源仓库克隆不使用 `--depth 1`，保留历史，供按技能计算 `reviewedCommit..HEAD` 的文件级 diff。

理由：审阅需要看到「上次确认之后改了什么」；浅克隆没有可比对的历史。
备选：`--filter=blob:none` 部分克隆——diff 时需要临时下载 blob，离线审阅会失败。

### D3. 审阅状态按技能记录

新增 `~/.manage-skills/sources-state.json`：

```json
{
  "version": 1,
  "sources": {
    "<source-id>": {
      "confirmed": true,
      "lastSuccessAt": "2026-12-02T08:00:00.000Z",
      "headCommit": "<sha>",
      "error": null,
      "skills": {
        "<仓库内相对路径>": { "hash": "<目录内容 hash>", "reviewedCommit": "<sha>" }
      }
    }
  }
}
```

`reviewedCommit` 存在每个技能上，而不是只存在源上。用户在审阅中跳过某个技能时，源级 HEAD 可以前进，被跳过的技能仍以自己的 `reviewedCommit` 为基准展示 diff。

理由：只存源级 `reviewedCommit` 会让「跳过」在下次拉取后丢失 diff 上下文。
备选：跳过时把源级 commit 停在旧值——会让所有其他技能的 diff 反复变大。

### D4. 索引条目扩展

`SkillRecord` 增加可选字段：`origin: 'local' | 'source'`、`sourceId`、`sourceUrl`、`unreviewed`、`reviewedHash`、`license`。源技能 id 固定为 `source:<sourceId>:<相对路径>`。目录 hash 覆盖技能目录下全部文件（按相对路径排序后拼接路径与内容 sha256），忽略 `.git`、`node_modules`、`dist`、`vendor`，不跟随符号链接，单文件超过 2MB 跳过并告警。

理由：只 hash `SKILL.md` 会漏掉脚本与资源的变更；固定 id 让标签、忽略对与审阅状态在重复扫描后仍能对上。
索引 `schemaVersion` 保持 2：新字段全部可选，旧索引读取后按 `origin: 'local'`、`unreviewed: false` 补齐。

### D5. 同步门与提升路径

`buildSyncPlan` 过滤两类条目：`origin === 'source'` 的技能一律不直接进入同步计划；`unreviewed === true` 的技能一律不进入计划。源技能要到达 Agent，只能先「提升到 hub」，再从目标 hub 走现有 `sync plan --hub`。

理由：源仓库是只读输入，不是分发源；未审门是第二层防线，防止未来某条路径把源技能直接塞进计划。
备选：允许已审源技能直接同步到 Agent——会绕过目标 hub 的权威性，且无法统一追溯。

### D6. 调度与失败隔离

桌面端启动时检查一次，运行期间每小时复查；`lastSuccessAt + 24h <= now` 视为到期。拉取串行执行，单源失败只更新该源 `error` 字段，其他源继续。手动「立即拉取」跳过到期判断，但只有成功才更新 `lastSuccessAt`。

理由：串行避免同时占用网络与磁盘；失败隔离保证一个坏源不拖垮整个索引。
备选：并发拉取——收益有限，错误归因变复杂。

### D7. git 能力注入

core 新增 `SourceGitRunner` 接口：`clone(url, dir)`、`pullFfOnly(dir)`、`head(dir)`、`diffNames(dir, from, to)`。CLI 用 `execFile('git', [...])` 固定参数实现；桌面端新增 Tauri 命令 `git_source_clone`、`git_source_pull`、`git_source_head`、`git_source_diff`，后端校验路径必须位于 `~/.manage-skills/cache/sources/` 下，使用固定子命令，不经过 shell。

理由：桌面端不能直接起 Node 子进程；固定子命令 + 路径白名单避免命令注入。
备选：桌面端内嵌 git 库（如 libgit2）——依赖体积与跨平台构建成本高。

### D8. 首次接入两阶段

`source add` 先克隆并扫描，把结果写入 `sources-state.json` 的 `pending`（技能数、LICENSE 是否存在、仓库 URL），不合并索引；用户确认后置 `confirmed: true` 并触发一次索引合并。取消时保留缓存，允许之后重新确认。

理由：克隆本身就是网络与磁盘动作，先给摘要再决定是否纳入，符合「来源白名单由用户逐条添加」。

### D9. 提升的目录与冲突

目标仓库本地 clone 默认 `~/.manage-skills/target/<repo-name>/`。提升写入 `kept/<skill-name>/`；`~/.manage-skills/promotions.json` 记录 `{skillName, sourceId, path, contentHash, promotedAt}`。同来源同名再次提升：复制到临时目录 → 校验 → 旧目录移入 `backups/promote-<timestamp>/` → 临时目录改名为正式目录；不同来源同名：目录名追加 `--<source-id>`；无台账记录但目录已存在：按冲突处理，追加后缀。

理由：不污染 hub 仓库的元数据文件；台账让「同来源更新」和「不同来源冲突」可区分。`scanHub` 同步识别 `kept/` 布局，提升后的技能可直接被 `diff` 与 `sync plan --hub` 读取。
备选：在技能目录内写来源 sidecar——会改变 hub 内容，影响 `diff` 结果。

### D10. CLI 表面

新增命令：`source add <url>`、`source list`、`source pull [id]`、`source review <id> [--confirm]`、`source remove <id>`；`promote <skill>`、`target set <url>`、`target status`。`diff --hub` 与现有 `sync` 参数保持不变。

## Risks / Trade-offs

- **本机未安装 git** → 首次拉取前执行 `git --version` 预检，失败时给出安装指引，不进入半完成状态。
- **超大仓库完整克隆耗时长** → 克隆前展示仓库 URL 与提示；单源索引上限 1000，扫描跳过超大文件；后续可增加克隆体积上限配置。
- **跳过审阅后 diff 基准错位** → D3 的按技能 `reviewedCommit` 已覆盖；若技能目录被上游重命名，按新路径作为新增技能处理。
- **Windows 目录大小写与重命名** → 冲突判断使用大小写不敏感比较；替换时先备份再改名，失败可回退。
- **目标 clone 落后远端** → 设置页「刷新状态」执行只读 `git fetch` 后显示 behind 数量；MUST NOT 自动 pull 或 push。
- **时钟回拨/休眠** → 到期判断容忍一次错过，下次启动或整点复查时补拉，不补偿多次。

## Migration Plan

1. 新字段全部可选：旧 `config.json`、旧 `index.json` 直接可用，新代码按 `origin: 'local'`、`unreviewed: false` 补齐。
2. `~/.manage-skills/cache/hub` 保持原样，`diff --hub` 行为不变；新源只写 `cache/sources/`。
3. 回滚：移除 `sources`/`targetRepo` 配置即可停止使用；新目录与新状态文件不影响旧版本读取，索引中的额外字段被旧版本忽略。
4. 无数据库迁移，无破坏性删除；移除源只把索引条目标记 `stale`。

## Open Questions

- 无。模型与向量相关决策属于 `vector-similarity` change。