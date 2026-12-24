import type { SkillRecord } from '../types/index.js';

/** 索引中的有效记录：已消失的 stale 记录不参与审计、同步与对比。 */
export function isActiveRecord(record: SkillRecord): boolean {
  return !record.stale;
}

export function filterActiveRecords(records: readonly SkillRecord[]): SkillRecord[] {
  return records.filter(isActiveRecord);
}
