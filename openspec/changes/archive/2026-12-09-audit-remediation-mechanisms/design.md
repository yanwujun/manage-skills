# Design

## 目标

让审计结果具备「处理完即消失」的闭环，同时保持既有的只读边界：审计与桌面端不自动修改、删除或升号任何技能文件。

## 决策

### D1 抑制 key 绑定内容 hash

抑制记录格式为：

```json
{
  "key": "invalid:C:\\Users\\me\\.claude\\skills\\demo\\SKILL.md#<sha256>",
  "kind": "invalid",
  "sides": [{ "path": "...", "hash": "..." }],
  "createdAt": "2026-12-09T00:00:00.000Z"
}
```

- key = `kind` + 全部 side 的 `path#hash` 排序拼接。
- 只按路径忽略会掩盖后续新变化；绑定 hash 后，文件内容一变 key 即失效，条目重新出现。
- 多 side 的 drift/dup 只有全部 side 的 hash 都未变时才保持抑制。

### D2 抑制表独立存放

- 位置 `~/.manage-skills/audit-suppressions.json`，不并入 `config.json`。
- 理由：抑制是审计专属状态，独立文件损坏时不牵连相似度偏好；删掉该文件即恢复全量审计。
- 由 core 提供容错加载与原子保存；损坏时按空表处理并告警，不阻断审计。

### D3 version-drift 与 unversioned 分流

- `findVersionDrifts` 为每条路径计算 `everVersioned = 历史条目中存在 version`。
- `everVersioned=true`：沿用现有「当前 version 段内 hash 变化」判定，产出 `version-drift`（warning）。
- `everVersioned=false`：内容相对首条历史发生变化时产出 `unversioned`（info），文案为「未声明版本」，不计入待处理。
- 理由：`version` 从未存在时，「未升号」没有语义；同时保留「该技能没有版本纪律」这一信号。

### D4 invalid 分层判定

- 字符串层（`parseSkillFile`）：检测 NUL 填充、空白内容、YAML 损坏、frontmatter 缺失。
- 字节层（`scan.readSkill`）：先做严格 UTF-8 校验，失败记为 `encoding`；符号链接失效与读取异常各有独立原因。
- `SkillRecord.errorKind` 为可选字段，旧索引缺省时按 `frontmatter-missing` 展示，保持向后兼容。

### D5 桌面端只读边界

- 忽略操作只写 `~/.manage-skills/audit-suppressions.json`，不写 `SKILL.md`。
- 「复制处理建议」把 `finding.suggestion` 复制到剪贴板；`version-drift` 的建议本身即 CLI 命令。
- 「打开所在文件夹」新增 Tauri `reveal_in_folder` 命令，先走 `authorize_read`；Windows 打开父目录，macOS `open -R`，Linux `xdg-open`。

### D6 展示口径

- `drift`、`dup`、`unversioned` 为信息级，卡片与数字使用中性色。
- `invalid`、`name-path-conflict`、有 version 的 `version-drift` 使用告警色。
- 审计页保留五→六类卡片跳转；卡片下新增问题清单作为逐条处置入口。

## 风险

- 新增 `unversioned` 会让审计页从五张卡变为六张卡，需要同步桌面端元数据与测试。
- 抑制表可能残留已不存在的路径；加载与匹配时忽略即可，无需清理命令。
- `reveal_in_folder` 依赖系统命令，需在 Windows 实机验证一次。

## 不做

- 不新增从历史快照恢复技能的命令。
- 不自动升号、不自动删除、不自动合并任何技能。
- 不新增 CLI 的 `audit ignore/unignore` 子命令；抑制由桌面端写入，CLI 只读取。
