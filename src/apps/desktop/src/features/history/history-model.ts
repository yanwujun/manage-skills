import type { HistoryCause, HistoryEntry, SkillRecord } from '@manage-skills/core';

/** 详情抽屉按路径取历史；路径无记录时退回按技能名聚合（改名或移动后仍可看到历史）。 */
export function entriesForSkill(entries: HistoryEntry[], record: SkillRecord): HistoryEntry[] {
  const byPath = entries.filter((entry) => entry.path === record.path);
  const source =
    byPath.length > 0
      ? byPath
      : entries.filter(
          (entry) => entry.name === (record.frontmatter.name ?? record.relativePath),
        );
  return [...source].sort(
    (a, b) => b.recordedAt.localeCompare(a.recordedAt) || a.path.localeCompare(b.path),
  );
}

export interface HistoryPair {
  older?: HistoryEntry;
  newer?: HistoryEntry;
}

/** 取已排序（新→旧）列表中的第 index 条与它的前一版做对比。 */
export function pairAt(entries: HistoryEntry[], index: number): HistoryPair {
  const newer = entries[index];
  const older = entries[index + 1];
  return { older, newer };
}

export function causeLabel(cause: HistoryCause): string {
  if (cause === 'sync') return '同步写入';
  if (cause === 'bump') return '手动升号';
  return '自动扫描';
}

export function formatHistoryTime(iso: string): string {
  const value = Date.parse(iso);
  if (Number.isNaN(value)) return iso;
  return new Date(value).toLocaleString('zh-CN', { hour12: false });
}