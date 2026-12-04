import { countReadOnlyResources, type ReadOnlyResource, type ReadOnlyResourceKind, type SkillRecord } from '@manage-skills/core';
import { buildConflicts } from '../conflicts/conflicts';

export interface OverviewCounts {
  skills: number;
  invalid: number;
  stale: number;
  unreviewed: number;
  conflicts: number;
  resources: Record<ReadOnlyResourceKind, number>;
  queue: number;
}

/**
 * 概览计数：只使用索引与队列里的现成数据，不触发相似度或向量计算。
 * 相似组数量刻意不在此处展示，避免首页出现长时间「计算中」。
 */
export function buildOverviewCounts(
  skills: SkillRecord[],
  resources: ReadOnlyResource[],
  queueLength: number,
): OverviewCounts {
  return {
    skills: skills.length,
    invalid: skills.filter((record) => record.status === 'invalid').length,
    stale: skills.filter((record) => record.stale).length,
    unreviewed: skills.filter((record) => record.unreviewed).length,
    conflicts: buildConflicts(skills).length,
    resources: countReadOnlyResources(resources),
    queue: queueLength,
  };
}