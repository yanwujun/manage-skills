# Tasks

## 1. core 检测与类型

- [x] 1.1 `report/types.ts` 增加 `unversioned` 与 `FindingEvidence.errorKind`；`types/index.ts` 的 `SkillRecord` 增加可选 `errorKind`；验证 `npm run typecheck` 通过
- [x] 1.2 `core/frontmatter.ts` 检测 NUL 填充与空白文件；`utils/encoding.ts` 新增严格 UTF-8 校验；`core/scan.ts` 写入 `encoding` / `read-failed` / `symlink-broken` 原因；验证 `frontmatter.test.ts` 通过
- [x] 1.3 `core/history.ts` 为每条漂移计算 `everVersioned`；`core/audit.ts` 产出 `unversioned`、按 `errorKind` 生成 invalid 建议；验证 `history.test.ts`、`audit.test.ts` 通过

## 2. 抑制机制与 CLI

- [x] 2.1 新增 `storage/audit-suppressions.ts`：key 生成、容错加载、原子保存、过滤 findings；从 `index.ts` 导出
- [x] 2.2 `core/audit.ts` 接受 `suppressions` 并同时影响 findings 与 counts；新增 `audit-suppressions.test.ts` 覆盖 key 稳定性与 hash 失效
- [x] 2.3 `apps/cli/src/io/paths.ts` 增加抑制表路径；`commands/audit.ts` 读取并传入；验证 `manage-skills audit` 与桌面端计数一致

## 3. 桌面端状态与设置页

- [x] 3.1 `store.ts` 增加 `auditSuppressions` 与忽略/撤销/载入动作
- [x] 3.2 新增 `features/settings/audit-suppressions-sync.ts`，启动载入、变化自动写回，损坏时只读告警；`App.tsx` 接入
- [x] 3.3 `SettingsView.tsx` 增加「已忽略的审计项」区块与撤销按钮；验证撤销后条目回到审计页

## 4. 审计页与文件定位

- [x] 4.1 `audit-groups.ts` 扩为六类，增加 `severity` 与 invalid 的 `reasonSummary`；更新 `audit-groups.test.ts`
- [x] 4.2 `AuditView.tsx` 新增问题清单，逐条提供「忽略 / 复制处理建议 / 打开所在文件夹」，信息级类目改中性色
- [x] 4.3 `api/fs.ts` 增加 `revealInFolder`；`src-tauri/src/main.rs` 新增并注册 `reveal_in_folder`（先 `authorize_read`）；`npm run test:rust` 通过

## 5. 文档与验证

- [x] 5.1 更新 `docs/audit.md`（六类、抑制表、损坏原因处置）、`docs/desktop.md`（问题清单与撤销）、`docs/manual.md` 第 4.4 节
- [x] 5.2 用 `scripts/shots-in-docker.ps1` 重新生成 `docs/images/manual/04-audit.png`
- [x] 5.3 运行 `npm run typecheck`、`npm test`、`npm run lint`、`npm run test:rust` 全部通过（按既有偏好走 `scripts/test-in-docker.ps1`）

## 6. 数据修复（机制落地后）

- [x] 6.1 从 `~/.cursor/skills/magpie-skills`（magpie skill-router）恢复 `~/.claude/skills/magpie-skills/SKILL.md`，复扫确认 invalid 归零
- [x] 6.2 为 `~/.claude/skills/gmsoft-test-accounts/SKILL.md` 写入抑制记录，待用户决定重建或删除
- [x] 6.3 重启桌面端复扫，确认应为：无效技能 0、版本未升号 0、未声明版本 4、跨根差异 7（信息级）

## 实施记录（2026-12-09）

- 1–5 已完成。容器内 `npm run build`、`typecheck`、`lint`、`test:rust` 全部通过。
- 容器内 `npm test`：498 / 499 通过。`src/apps/cli/test/local-embedding.test.ts` 因 Alpine 缺少 glibc（`ld-linux-x86-64.so.2`）无法加载 `onnxruntime-node`，属测试镜像环境限制；该用例在宿主机单独运行通过。
- 6.1：`~/.cursor/skills/magpie-skills` 与 `~/.claude/skills/magpie-skills` 均已不存在，无法按原计划从 Cursor 恢复；当前索引中 invalid = 0，损坏条目已不再出现。
- 6.2：`~/.claude/skills/gmsoft-test-accounts` 已不存在，无需写入抑制记录。
- 6.3：`node dist/cli.js audit` 实测 invalid 0、version-drift 0、unversioned 4、drift 7（信息级）。
