# Proposal

## Why

审计页目前只检出问题并给一句文案建议，缺少闭环：

- 本次实测 `invalid` 2 条的文件内容是全 NUL，现有建议「补齐或修复 frontmatter」无法执行，原因文案也误报为「frontmatter 缺失」。
- 4 条 `version-drift` 全部是「从未声明 version」的技能，`version bump` 只会得到 0.1.0 的假版本语义。
- 已知的跨根差异（本次 7 条）与已确认的无效项没有「忽略/已处理」入口，长期占用告警色数字。
- 桌面端只读展示，用户没有复制处理建议、定位文件或撤销忽略的入口。

## What Changes

- `invalid` 增加损坏原因分类：NUL 填充、空文件、编码损坏、YAML 损坏、缺少 frontmatter、读取失败、链接失效；审计建议按原因给出可执行动作。
- `version-drift` 只对历史中声明过 `version` 的技能生效；从未声明 `version` 的变更改判为信息级 `unversioned`（未声明版本），不计入待处理。
- 新增审计抑制表 `~/.manage-skills/audit-suppressions.json`：按 `kind + 全部 side 的 path#hash` 记录忽略项，任一文件内容变化后 key 失效并重新报出。
- 桌面审计页新增问题清单，支持「忽略 / 复制处理建议 / 打开所在文件夹」；设置页提供已忽略项撤销；信息级类目使用中性色。
- CLI `audit` 读取同一份抑制表，与桌面端计数口径一致。

## Capabilities

### Modified Capabilities

- `skill-audit`：损坏原因分类、version-drift 口径、未声明版本、审计抑制。
- `audit-report-view`：六类审计汇总、问题清单与处置动作、信息级配色。
- `desktop-settings`：已忽略审计项的查看与撤销。

## Impact

- core：`report/types.ts`、`types/index.ts`、`core/{frontmatter,scan,history,audit}.ts`、`utils/encoding.ts`、`storage/audit-suppressions.ts`（新增）、`report/markdown.ts`。
- CLI：`io/paths.ts`、`commands/audit.ts`。
- 桌面端：`store.ts`、`App.tsx`、`features/audit/**`、`features/settings/**`、`api/fs.ts`、`src-tauri/src/main.rs`（新增 `reveal_in_folder`）。
- 数据：新增 `~/.manage-skills/audit-suppressions.json`；不改写任何 `SKILL.md`。
- 文档：`openspec/specs/skill-audit/spec.md`（归档时同步）、`docs/audit.md`、`docs/desktop.md`、`docs/manual.md`、审计页截图。
