# manage-skills 桌面端指南

## 功能概览

- **概览**：一屏展示技能与六类资源数量、同名加载冲突、待执行同步、invalid/stale/unreviewed 计数与索引时间；只使用索引现成数据，不触发相似度或向量计算。
- **资源目录**：集中查看 Claude Code / Cursor / Codex / Hermes（含 WSL 实例）下的技能，支持关键词搜索、来源/状态/标签组合筛选与分页；点击技能卡片可查看 `SKILL.md` 原文。指令、记忆、MCP、Hooks、子代理提供只读视图，支持关键词搜索、来源 Agent 筛选、分页与点击查看文件原文。
- **技能对比**：分「跨根清单」与「加载冲突」两个 Tab。跨根清单按 Agent 聚合，列出仅左侧 / 仅右侧 / 两侧共有，同名不同内容可打开双栏文件对比；加载冲突只处理同一 Agent 内同名技能，支持逐条选边（选边不写盘）。
- **相似组审查**：后台 Web Worker 计算相似度，按分数排序，展示描述/正文分项得分与链式提示，支持查看详情、并排对比两份正文、加入同步队列、标记不是重复与阈值调整；语义相近（仅向量命中）分组同样支持成员卡片、并排对比、保留入队与标签过滤，并计入顶部组数与空状态判断。
- **主题分布**：从技能、指令与记忆正文提取高频词生成词云，可按资源类型与来源 Agent 过滤；点击词条列出包含该词的文档并打开只读详情，也可把无效词加入本机忽略表。统计只在内存中完成。
- **审计汇总**：按 drift / dup / invalid / name-path-conflict / version-drift / unversioned 六类分组，错误、警告、信息级用不同颜色区分；类别卡片等高等、可键盘操作，点击跳转到技能列表并按路径聚焦，状态筛选自动选中该类别；分组标题右侧提供「在技能列表查看」，逐条可「忽略 / 复制处理建议 / 打开所在文件夹」。全部为 0 时显示「未发现审计问题」空状态。不写入任何技能文件。
- **版本历史**：技能详情抽屉中的「版本历史」展示时间线与相邻两版双栏对比；桌面端「扫描刷新」自动写入 `cause: scan`，同步执行的 `created`/`updated` 条目写入 `cause: sync`，写入失败仅提示警告；升号仍由 CLI `version bump` 完成。
- **同步工作区**：队列展示 → 预演确认 → 逐条备份与原子写入 → 结果页提供一键复制恢复命令与「恢复本次备份」入口。队列为空时显示空状态，可直接跳转到「同名冲突」或「相似组」。
- **备份管理**：仅列出 `~/.manage-skills/backups/` 下符合同步时间戳命名的备份（`promote-*`、`prune-*` 等其他目录不展示也不参与清理计数），每份备份可「恢复…」（全量或按单技能恢复，先自动创建 pre-restore 备份并展示成功/失败明细），也支持按保留份数预览并二次确认删除；默认保留最近 50 份。
- **差异报告**：点击「选择本地 HUB 目录」后由 Rust 原生目录选择器授权本地 hub 目录（仅本次会话只读，不加入扫描根，取消不授权），运行 hub-and-spoke 对比，查看仅在 hub / 仅在 agent / 同名不同内容三类结果，并导出 markdown 或 JSON 到 `~/.manage-skills/reports/`；远程 git hub 请使用 CLI `diff`。
- **中文译文**：读取 `~/.manage-skills/translations.json`，卡片与详情优先显示中文名称/描述；技能内容变化后旧译文自动回退原文。「设置 → 中文译文」可导出待翻译 JSON 或导入译文 JSON，文件只能经系统原生文件选择器选择授权（`import` 打开文件、`export` 选择保存位置，仅本次会话有效；渲染层不能直接传任意路径授权），导入文件限制 5 MB、导出内容限制 20 MB，导出不能覆盖 `~/.manage-skills/translations.json`；也可用 CLI `translate import/export`，见 [docs/translate.md](./translate.md)。

> 桌面端安装包当前仅提供 Windows（NSIS）；技能扫描本身支持 macOS/Linux，但桌面应用尚未提供对应安装包。

## 审计汇总与忽略项

- 六张类别卡片展示各自条目数；错误级（invalid / name-path-conflict）用错误色，警告级（version-drift）用警告色，信息级（drift / dup / unversioned）用中性色。无效技能卡片额外按 `errorKind` 汇总原因（如「NUL 填充 ×2」）。
- 点击卡片进入对应分组：只列出该类的发现项，展示路径、证据摘要与处理建议；每一侧可「打开所在文件夹」，「复制处理建议」把建议文本写入剪贴板。
- 「忽略」把当前发现写入 `~/.manage-skills/audit-suppressions.json`，报告与计数立即排除；「撤销忽略」在设置页「已忽略的审计项」中操作。忽略键包含各侧路径与内容 hash，内容变化后该条会重新出现。
- 从概览或卡片跳到技能列表时，状态筛选自动选中对应审计类别（以虚拟项显示）；手动切换状态或清除筛选会退出审计聚焦。跳转/关闭/手动切换都会同步搜索词与状态，避免列表与卡片计数不一致。
- 抑制文件损坏或读取失败时设置页显示错误提示并暂停写入，防止覆盖原文件。

## 技能列表、分页与详情

- 技能列表与五类只读资源共用分页条：默认每页 20 条，可切换 20 / 50 / 100 条每页；显示「共 N 条 · 第 x / y 页」，首页与末页自动禁用上一页/下一页。结果不足 2 页时只显示「共 N 条」，不出现每页条数与翻页按钮。
- 页码按视图独立保存：技能列表停在第 3 页时进入指令视图从第 1 页开始，返回技能列表仍是第 3 页。每页条数在六类资源间共享，任一处修改后其他视图同步生效，并把各视图页码重置为第 1 页。
- 搜索词、来源/状态筛选或标签发生变化时，对应视图回到第 1 页。
- 卡片第一行是名称与状态，第二行是描述（最多两行），第三行是来源、版本、修改时间与标签；右侧「…」菜单提供复制路径、打开所在文件夹，配置目标仓库后出现「提升到 hub」。已选边或待归档的技能会在卡片上标出「已入队 / 待归档」。
- 点击技能卡片打开右侧只读详情抽屉，以等宽原文展示 `SKILL.md`（含 frontmatter）、路径、来源、标签与状态；只在打开时读取文件，读取失败显示错误。预览有 2 MiB 上限：超过时只读取前 2 MiB 并在末尾提示「仅显示前 2 MB，完整内容请用外部编辑器打开」，不提供编辑、同步或提升操作。
- 关闭详情后列表页码与筛选保持不变；卡片默认、悬停与选中三态使用不同边框/背景区分。

## 只读资源（指令 / 记忆 / MCP / Hooks / 子代理）

- 五类资源均为只读：不提供编辑、同步或提升入口，视图顶部固定显示「仅供查看，不支持同步或编辑」与资源总数。
- 搜索匹配文件名称、完整路径与来源 Agent（`\` 与 `/` 等价）；搜索框旁的来源筛选只列出当前类别实际存在的 Agent，并实时显示「命中数 / 总数」。
- 列表使用与技能一致的分页条，页码按视图独立、每页条数共享；结果不足 2 页时不出现翻页控件。
- 点击任意条目打开右侧只读详情抽屉，展示文件名、来源 Agent、完整路径、大小、修改时间与文件原文；只在打开时读取，加载中显示进度，读取失败显示错误；超过 2 MiB 时只显示前 2 MiB 并提示截断。
- 关闭抽屉后列表页码、搜索词与来源筛选保持不变；无任何资源与筛选无命中使用不同空状态提示，无命中时提供「清空筛选」。

## 技能对比（跨根清单与加载冲突）

- 导航「治理 → 技能对比」包含两个 Tab：
  - **跨根清单**：选择左右两个 Agent（如 Cursor 与 Claude Code），按 Agent 聚合全部实例，展示仅左侧、仅右侧与两侧共有三组清单及数量。
  - **加载冲突**：只列出同一 Agent 内同名且内容不同的技能，跨 Agent 同名不再算冲突。
- 跨根清单中：
  - 「仅左侧 / 仅右侧」技能可点击打开单栏只读详情，抽屉标注来源侧。
  - 共有技能按内容 hash 分为「内容相同」与「内容不同」；内容相同不提供打开入口，内容不同提供「对比」。
  - 双栏对比展示左右 `SKILL.md` 原文预览、行号对齐、差异行高亮，默认同步滚动，可通过「同步滚动」开关切换为独立滚动；单侧超过 2 MiB 时同样截断并提示。
- 跨根清单与双栏对比均为只读，不提供写入、同步、合并或编辑操作；切换 Tab 或关闭对比后保留已选 Agent。

## 相似组并排对比与主题分布

- 相似组的「两两相似度明细」每行提供「并排对比」：弹窗上方为元信息对照（名称 / 来源 / 路径 / 版本 / 标签 / 描述 / 内容 hash），下方复用双栏差异视图展示两份 `SKILL.md`（超过 2 MiB 截断并提示），默认同步滚动。
- 对比弹窗内可直接「保留左侧 / 保留右侧并加入队列」（复用相似组的入队与归档逻辑），或标记该对「不是重复」。
- 语义相近（仅向量命中）分组与词法组共用成员卡片（查看详情、保留并加入队列、待归档与已入队状态）与「并排对比 / 标记不是重复」操作，同样受顶部标签过滤与「共 N 组相似技能」计数约束，区段标题保留「仅向量命中，默认排序不受影响」说明。
- 导航「治理 → 主题分布」从技能（名称、描述、正文）、指令与记忆文件中提取主题词；中文优先使用内置 ICU 分词，不可用时回退 2-gram。
- 词云字号按词频缩放，同一文档内单个词最多计 5 次，避免单个长文件主导；词云、高频词标签与文档列表均可点击。
- 读取上限 2 MiB（2 MB）/文件，失败或超限文件跳过并提示；按「源范围 + Agent + 路径/修改时间」缓存到内存，切换过滤不重复读取，「重新统计」清空缓存。
- 词条详情提供「忽略此词」，忽略列表写入 `~/.manage-skills/insight-stopwords.json` 并即时重算；词云上方可展开「管理」逐个恢复。

## 权限范围

- 默认仅读取已授权的 Agent 技能目录及 `~/.manage-skills/` 索引与备份目录；`~/.claude.json` 作为只读单文件例外纳入（Claude MCP 配置）。Windows 下同时自动探测 `\\wsl$` / `\\wsl.localhost` 各发行版的 `/home/*` 与 `/root`，其下 Agent 目录以只读 WSL 实例纳入发现与扫描，不可达发行版不影响其它实例。
- 读取授权先做词法路径校验，再解析已存在祖先的真实路径二次校验；经符号链接/目录联接指向授权范围外（含 `~/.claude.json` 本身是指向范围外的链接）的读取会被拒绝并明确报错。
- 未授权路径的读取请求会被 Tauri 后端白名单拒绝；扫描根只能在「设置 → 已授权扫描根」中通过系统原生目录选择器（Rust `pick_scan_root`）显式授权额外目录，命令会校验目录存在、写入桌面授权与共享 `config.json.scanRoots`，取消不修改配置；移除时仅允许移除用户添加的扫描根，并同步更新桌面授权与共享 `config.json.scanRoots`。
- 本地 hub 目录只通过差异报告页的系统原生目录选择器（Rust `pick_hub_dir`）授权：校验目录存在并记录归一化路径与 canonical 真实路径别名，仅本次会话获得只读授权，不加入扫描根；渲染层不能直接传入任意路径获取授权，取消选择不产生授权。
- 译文导入/导出文件同样只能经系统原生文件选择器（Rust `pick_translation_file`）授权：只接受 `.json`、父目录必须存在，并记录归一化路径与「真实父目录 + 文件名」别名；权限仅本次会话有效，读写时校验真实路径（文件本身是符号链接会被拒绝）。原接收渲染层路径参数的 `grant_hub_dir` / `grant_translation_file` 命令已移除。
- 渲染层可调用的写/删 IPC 仅限已知目标：同步执行（`~/.manage-skills/backups/<同步时间戳>/` 内的文件与 `.lock` 锁，以及写回已授权 Agent 根或配置扫描根内的目标 `SKILL.md`）、备份清理与恢复（仅删除同步时间戳子目录；恢复仅写回清单内且位于已授权 Agent 根或配置扫描根下的 `SKILL.md`，写前先存 `pre-restore/` 备份）、版本历史（`history.jsonl` 与 `blobs/<hash>.md`）、差异报告导出（`reports/hub-diff-*.md|json`）、向量缓存（`vectors/*.jsonl`）以及根目录状态文件（`config.json`、`index.json`、`sources-state.json`、`audit-suppressions.json`、`translations.json`、`insight-stopwords.json`、`promotions.json`、`similarity.json`）。`desktop-settings.json`、`cache/**`、`target/**`、`plans/**` 等非白名单路径一律拒绝写入；`copy_file` 不能以配置文件为目标。
- 原子写文件（`write_text_file_atomic` / `write_file_atomic_bytes`）会拒绝目标本身为符号链接，并解析父目录真实路径二次校验；`create_dir` 仅允许 `~/.manage-skills` 根及已知子目录（`backups/<同步时间戳>`、`pre-restore`、`reports`、`vectors`、`blobs`），`remove_dir` 仅允许同步时间戳备份目录且拒绝符号链接目录。
- `copy_dir`（提升）先完成读来源与目标 clone 授权，拒绝来源与目标相同或互相包含，再在目标父目录内创建 `.tmp-*` 暂存目录并在失败时清理；目标父目录必须位于 `~/.manage-skills` 内，不能直接替换 `~/.manage-skills` 本身，授权失败不会在磁盘留下新建目录。
- `config.json` 的 `scanRoots` 只能由 Rust 原生对话框命令修改；渲染层通过通用原子写修改 `scanRoots` 会被拒绝，其它配置字段保存不受影响。
- `~/.manage-skills/cache/sources/` 源仓库缓存为只读，桌面端拒绝向其中写入文件；拉取/克隆到其他目录不受影响。
- 源仓库与目标仓库的 git 地址仅接受 `https://`、`http://`、`ssh://`、`git://` 与 `git@host:path`，桌面端拒绝 `file://`、前导 `-`、空白/控制字符、反斜杠与未知协议；校验不通过时不写入配置、不调用 git。git 子进程禁用 `file` 等危险协议，diff 的 revision 仅允许安全字符集，`git_status` 仅允许源缓存与目标仓库目录。
- 同名冲突、相似组与同步队列统一排除已失效（stale）、来源仓库缓存（`origin: source`）与未审阅（`unreviewed`）的技能，不作为可选来源。
- **读取大小上限**：桌面读取文本/字节统一上限 2 MiB（`MAX_FILE_BYTES = 2 * 1024 * 1024`）。详情与对比预览使用 `read_text_file_preview`，超限时只读取前 2 MiB 并提示；`read_text_file`、`read_file_bytes` 及前端 `api/fs.ts` 在读取前检查大小，超限直接返回「文件超过 2 MB 大小上限，已拒绝读取」。桌面扫描（`SKILL.md` 等）、相似度与主题分布在单个文件超限或读取失败时按该项错误/跳过并提示，不中断其余内容；核心引擎的来源读取同用 2 MiB 上限。译文导入/导出文件分别另用 5 MB（导入文件）与 20 MB（内容）上限。

## 本机向量模型与 CSP

- 本机模型（`bge-small-zh-v1.5`）随应用分发，`script-src` 必须允许 `'wasm-unsafe-eval'` 与 `blob:`；ONNX Runtime 会以 blob 模块方式加载 WASM 工厂。`worker-src` 需允许 `blob:`。
- `env.allowLocalModels` 必须显式为 `true`、`allowRemoteModels` 为 `false`，否则 Transformers.js 会认为本地与远程模型都被禁用。
- 不要覆盖 `env.backends.onnx.wasm.wasmPaths`：手写路径会让 ORT 通过 blob 模块加载工厂，工厂解析不到同级 wasm，Tauri 回落到 `index.html` 后被当作 wasm 编译（`expected magic word`）。当前 transformers 版本自带带哈希的 asyncify 构建，直接使用即可。
- 上述约束由 `src/apps/desktop/test/tauri-csp.test.ts` 盯住 CSP 与 capability 最小权限部分；模型加载失败时相似度页会显示「向量信号不可用」并回退词法。
- 生产与开发 CSP 均不再放行任意 `https:`/`wss:`；`connect-src` 仅允许 `'self'`、`ipc:`、`http://ipc.localhost` 与本机明文回环 `http://localhost:*`、`http://127.0.0.1:*`、`http://[::1]:*`（IPv6 回环）；开发 CSP 额外保留 `ws://localhost:1420` 与 `http://localhost:1420` 供 Vite 开发服务器使用。
- 桌面 capability（`src/apps/desktop/src-tauri/capabilities/default.json`）采用最小权限集合，仅声明 `updater:allow-check`、`updater:allow-download-and-install`、`process:allow-restart`；不授予 `core:default`、`dialog:default`、`process:default`。所有文件、扫描根、hub 与译文选择器操作都走自定义 Rust 命令，`tauri_plugin_dialog` 只在 Rust 侧调用，渲染层没有直接打开对话框或任意文件系统插件的权限。
- 远程嵌入端点由 `src/apps/desktop/src/features/settings/embedding-endpoint.ts` 判定：仅接受 `http`/`https`，本机例外严格为 `http` 且 hostname 精确匹配 `localhost`、`127.0.0.1`、`::1`，其余端点必须 `https`；外部端点首次启用或切换到不同规范化端点时重新弹隐私确认，规范化后相同不重复确认，取消不写盘。但渲染层 CSP 已不再允许任意外部 `https:`，当前桌面端直接请求仅限本机回环端点，外部远程向量端点请使用 CLI 或后续受控 Rust 命令通道（不要通过放宽 CSP 解决）。

## 外观与主题

- 设置页「外观」提供三档主题：跟随系统、浅色、深色；侧栏底部图标可循环切换。偏好保存在 `localStorage` 的 `manage-skills:theme`，不写入 CLI 共享配置。
- 深色底色为分层深灰（`#0d1117` / `#161b22` / `#30363d`），不是纯黑；状态色在深色下单独取值以保证对比度。
- 首帧主题由 `public/theme-boot.js` 在 `<head>` 阻塞执行后写入 `<html data-theme>`；该脚本走同源加载，不扩大 CSP。
- 布局尺寸、中性色板、边框色（`--msk-border-default` / `--msk-border-strong`）、状态色与差异高亮（`--msk-diff-added-bg` / `--msk-diff-removed-bg`）定义在 `src/apps/desktop/src/theme.css` 的 CSS 变量中；MUI 主题由 `src/theme/create-theme.ts` 按解析后的模式创建。

## 使用手册截图

`docs/manual.md` 的配图由演示数据在容器内生成，不读取真实用户目录：

```powershell
.\scripts\shots-in-docker.ps1          # 首次会构建截图镜像，之后复用
.\scripts\shots-in-docker.ps1 -RebuildImage
```

- 演示数据在 `src/apps/desktop/src/demo/backend.ts`：`VITE_DEMO=1` 时 `api/fs.ts` 把 Tauri invoke 转发到内存虚拟目录，扫描、审计、相似度仍走 core 的真实逻辑。
- `scripts/screenshot-manual.mjs` 用 Playwright 固定视口 1296×812、时区 Asia/Shanghai 与主题逐页截图，直接覆盖 `docs/images/manual/`。
- 镜像 `Dockerfile.shots` 自带 Chromium 与 Noto CJK 字体；截图脚本会隐藏滚动条并展开固定高度的比较列表，避免 Linux 下的裁切色带。

## GitHub Releases 发布说明与 Windows SmartScreen 绕过步骤

Windows 安装包（NSIS `.exe`）当前未购买商业 EV 代码签名证书，首次运行时 Windows Defender SmartScreen 可能弹出「Windows 已保护你的电脑」提示。

1. 从 GitHub Releases 下载对应版本的 `manage-skills_<version>_x64-setup.exe`。
2. 双击运行安装程序，若出现 SmartScreen 拦截弹窗，点击 **「更多信息」**（More info）。
3. 核对发布者与下载来源为本项目官方 Releases 后，点击 **「仍要运行」**（Run anyway）完成安装。
4. 安装完成后启动应用，索引与备份默认读写 `~/.manage-skills/`。
