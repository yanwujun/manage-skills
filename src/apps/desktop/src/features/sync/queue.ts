import { syncRecordExclusionReason, type SkillRecord, type SyncPlan, type SyncPlanItem } from '@manage-skills/core';
import { buildConflicts } from '../conflicts/conflicts';

/** create/update：同步写入；archive：仅移除改名副本的 SKILL.md（执行前先备份）。 */
export type SyncAction = 'create' | 'update' | 'skip' | 'archive';
export type SyncLinkMode = 'copy' | 'symlink';

export interface SyncQueueItem {
  id: string;
  skillName: string;
  direction: string;
  action: SyncAction;
  linkMode: SyncLinkMode;
  sourceInstance: string;
  sourceRoot: string;
  sourcePath: string;
  sourceHash: string;
  targetRoot: string;
  targetPath: string;
  /** 目标当前内容 hash；创建类条目显式为 null */
  targetHash: string | null;
  targetInstance: string;
  targetAgent: SkillRecord['agent'];
}

export function recordName(record: SkillRecord): string {
  return record.frontmatter.name ?? record.relativePath;
}

/**
 * 执行结果中仍为 failed 的队列条目：保留在队列里，修正后可直接重试。
 * 成功（created/updated/archived）与跳过（skipped）的条目视为已结算，不再留在队列中。
 */
export function failedQueueItems(
  queue: SyncQueueItem[],
  results: ReadonlyArray<{ id: string; status: string }>,
): SyncQueueItem[] {
  const failed = new Set(results.filter((result) => result.status === 'failed').map((result) => result.id));
  return queue.filter((item) => failed.has(item.id));
}

/**
 * 执行完成后需要清理的同名选边键（只清理已结算条目的选边）。
 * - 已结算条目自身的技能名；
 * - 已结算归档条目的保留方：相似组「保留并加入队列」会以保留方的技能名写入 selections，
 *   其键不一定等于被归档副本的名字，若不清理会残留角标。
 * - 若该技能名仍有未结算（remaining）条目，则保留选边，否则重试时无法重新生成这些条目。
 */
export function selectionNamesToClear(
  queue: SyncQueueItem[],
  selections: Record<string, string>,
  remaining: SyncQueueItem[] = [],
): string[] {
  const remainingIds = new Set(remaining.map((item) => item.id));
  const settled = queue.filter((item) => !remainingIds.has(item.id));
  const remainingNames = new Set(remaining.map((item) => item.skillName));
  const names = new Set(settled.map((item) => item.skillName));
  const keepPaths = new Set(settled.filter((item) => item.action === 'archive').map((item) => item.sourcePath));
  for (const [name, path] of Object.entries(selections)) {
    if (keepPaths.has(path)) names.add(name);
  }
  return [...names].filter((name) => !remainingNames.has(name));
}

/**
 * 把冲突选边与相似组归档意图转换为同步队列。
 * - selections：同名冲突（技能名 -> 保留路径）→ update 条目；
 * - archiveTargets：改名副本（待归档路径 -> 保留路径）→ archive 条目。
 */
export function buildSyncQueue(
  skills: SkillRecord[],
  selections: Record<string, string>,
  archiveTargets: Record<string, string> = {},
): SyncQueueItem[] {
  const eligible = skills.filter((record) => !syncRecordExclusionReason(record));
  const groups = buildConflicts(eligible);
  const items: SyncQueueItem[] = [];

  for (const group of groups) {
    const selected = selections[group.key] ?? selections[group.name];
    if (!selected || selected === 'skip') continue;
    const source = group.sides.find((side) => side.path === selected);
    if (!source) continue;

    for (const side of group.sides) {
      if (side.path === selected) continue;
      items.push({
        id: `${group.name}:${side.path}`,
        skillName: group.name,
        direction: `${source.instanceId} → ${side.instanceId}`,
        action: 'update',
        linkMode: 'copy',
        sourceInstance: source.instanceId,
        sourceRoot: source.root,
        sourcePath: source.path,
        sourceHash: source.hash,
        targetRoot: side.root,
        targetPath: side.path,
        targetHash: side.hash,
        targetInstance: side.instanceId,
        targetAgent: side.agent,
      });
    }
  }

  const byPath = new Map(eligible.map((record) => [record.path, record]));
  const queuedTargets = new Set(items.map((item) => item.targetPath));
  for (const [targetPath, keepPath] of Object.entries(archiveTargets)) {
    const target = byPath.get(targetPath);
    const keep = byPath.get(keepPath);
    if (!target || !keep || targetPath === keepPath) continue;
    // 同一路径已有同步写入时不再叠加归档，避免对同一文件产生两种动作
    if (queuedTargets.has(targetPath)) continue;
    queuedTargets.add(targetPath);
    items.push({
      id: `archive:${targetPath}`,
      skillName: recordName(target),
      direction: `${keep.instanceId} → 归档`,
      action: 'archive',
      linkMode: 'copy',
      sourceInstance: keep.instanceId,
      sourceRoot: keep.root,
      sourcePath: keep.path,
      sourceHash: keep.hash,
      targetRoot: target.root,
      targetPath,
      targetHash: target.hash,
      targetInstance: target.instanceId,
      targetAgent: target.agent,
    });
  }

  return items.sort((a, b) => a.skillName.localeCompare(b.skillName) || a.id.localeCompare(b.id));
}

export function summarizeQueue(items: SyncQueueItem[]): {
  create: number;
  update: number;
  archive: number;
  skip: number;
} {
  let create = 0;
  let update = 0;
  let archive = 0;
  let skip = 0;
  for (const item of items) {
    if (item.action === 'create') create += 1;
    else if (item.action === 'update') update += 1;
    else if (item.action === 'archive') archive += 1;
    else skip += 1;
  }
  return { create, update, archive, skip };
}

/**
 * 转为与 sync-engine 共享的 SyncPlan 结构（供契约测试与恢复链路使用）。
 * archive 不属于 core SyncPlan 的动作语义，因此不写入计划，由桌面端 manifest 单独记录。
 */
export function toSyncPlan(
  items: SyncQueueItem[],
  hubRoot = '',
  planId = `desktop-${Date.now()}`,
): SyncPlan {
  const planItems: SyncPlanItem[] = items
    .filter((item) => item.action !== 'archive')
    .map((item) => ({
      id: item.id,
      skillName: item.skillName,
      direction: 'push',
      action: item.action === 'create' ? 'create' : 'update',
      resourceType: 'skill',
      sourcePath: item.sourcePath,
      targetPath: item.targetPath,
      sourceHash: item.sourceHash,
      targetHash: item.action === 'create' ? null : item.targetHash,
      linkMode: item.linkMode,
      agent: item.targetAgent,
      status: item.action === 'skip' ? 'skipped' : 'pending',
    }));
  return {
    id: planId,
    createdAt: new Date().toISOString(),
    hubRoot,
    direction: 'push',
    items: planItems,
    counts: {
      create: items.filter((item) => item.action === 'create').length,
      update: items.filter((item) => item.action === 'update').length,
      link: planItems.filter((item) => item.linkMode === 'symlink').length,
      skipped: items.filter((item) => item.action === 'skip').length,
      conflict: 0,
      total: planItems.length,
    },
  };
}
