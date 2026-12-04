# 中文译文

为英文技能补充中文名称与描述。译文是 sidecar 数据，不修改任何 `SKILL.md`。

## 流程

```bash
# 1. 先扫描，确保索引是最新的
npx manage-skills scan

# 2. 导出待翻译技能（默认只导出描述为英文且尚无译文的条目）
npx manage-skills translate export --out pending.json

# 3. 翻译 pending.json 中的 nameZh / descriptionZh
# 4. 回填
npx manage-skills translate import pending.json
```

`translate import` 接受三种输入格式：

```json
{ "skills": [{ "path": "C:/Users/me/.claude/skills/pdf-toolkit/SKILL.md", "hash": "...", "nameZh": "PDF 工具", "descriptionZh": "..." }] }
```

```json
{ "entries": { "C:/Users/me/.claude/skills/pdf-toolkit/SKILL.md": { "nameZh": "PDF 工具", "descriptionZh": "..." } } }
```

也可以直接传顶层数组。`hash` 可选；缺省时用当前索引里的 `hash` 兜底。

## 存储与过期

- 译文保存在 `~/.manage-skills/translations.json`，`schemaVersion` 为 1。
- 每条译文带 `sourceHash`；技能内容变化后 hash 不一致，旧译文自动视为过期，不会继续展示。
- 桌面端启动或点击「扫描刷新」时读取译文，卡片与详情优先显示中文；原文仍保留在详情与悬浮提示中。
- 桌面端「设置 → 中文译文」也提供「导出待翻译 JSON / 导入译文 JSON」，文件通过系统对话框选择；导入后立即刷新界面，无需重启。

## 注意

- `translate export` 只导出有描述、描述不含中日韩字符、且尚无 `descriptionZh` 的技能。
- 导入会按技能绝对路径合并，不会删除文件中已有的其他条目。
- 译文文件损坏或 `schemaVersion` 不认识时，`translate import` 会拒绝写入，避免覆盖无法识别的数据。