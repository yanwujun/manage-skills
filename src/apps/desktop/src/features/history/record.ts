import {
  buildHistoryEntryFromFile,
  detectHistoryChanges,
  joinPath,
  loadHistory,
  persistHistoryEntries,
  type AgentId,
  type FileSystem,
  type HistoryEntry,
  type HistoryStoragePaths,
  type SkillRecord,
} from '@manage-skills/core';

export interface RecordHistoryResult {
  added: number;
  warnings: string[];
}

/** 同步队列中记录历史所需的最小字段（与 SyncQueueItem 结构兼容）。 */
export interface SyncHistoryQueueItem {
  id: string;
  targetPath: string;
  targetAgent: AgentId;
  targetInstance?: string;
}

/** 同步结果中记录历史所需的最小字段（与 SyncItemResult 结构兼容）。 */
export interface SyncHistoryResult {
  id: string;
  status: string;
  targetPath?: string;
  targetAgent?: AgentId;
  targetInstance?: string;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 桌面端历史存储路径：history.jsonl 位于 ~/.manage-skills，快照目录为同级 blobs/。 */
export function historyStorageFor(
  manageSkillsDir: string,
  historyPath: string,
): HistoryStoragePaths {
  return { historyPath, blobsDir: joinPath(manageSkillsDir, 'blobs') };
}

/** 扫描后写入 cause: scan 的历史；相同 hash 不重复写入，失败转为警告不抛出。 */
export async function recordScanHistory(
  fs: FileSystem,
  storage: HistoryStoragePaths,
  records: readonly SkillRecord[],
): Promise<RecordHistoryResult> {
  const warnings: string[] = [];
  let added = 0;
  try {
    const loaded = await loadHistory(fs, storage.historyPath);
    if (loaded.error) warnings.push(loaded.error);
    const changes = detectHistoryChanges([...records], loaded.entries, { cause: 'scan' });
    if (changes.length > 0) {
      const persisted = await persistHistoryEntries(fs, storage, changes, loaded.entries);
      added = persisted.added.length;
      warnings.push(...persisted.warnings);
    }
  } catch (error) {
    warnings.push(`扫描历史写入失败：${errorMessage(error)}`);
  }
  return { added, warnings };
}

/**
 * 同步完成后只为 created/updated 条目写 cause: sync 的历史；
 * archived/skipped/failed 不写入。失败转为警告不抛出。
 */
export async function recordSyncHistory(
  fs: FileSystem,
  storage: HistoryStoragePaths,
  queue: readonly SyncHistoryQueueItem[],
  results: readonly SyncHistoryResult[],
): Promise<RecordHistoryResult> {
  const warnings: string[] = [];
  let added = 0;
  try {
    const loaded = await loadHistory(fs, storage.historyPath);
    if (loaded.error) warnings.push(loaded.error);
    const byId = new Map(queue.map((item) => [item.id, item]));
    const entries: HistoryEntry[] = [];
    const seenPaths = new Set<string>();

    for (const result of results) {
      if (result.status !== 'created' && result.status !== 'updated') continue;
      const item = byId.get(result.id);
      const targetPath = item?.targetPath ?? result.targetPath;
      const agent = item?.targetAgent ?? result.targetAgent;
      const instanceId = item?.targetInstance ?? result.targetInstance;
      if (!targetPath || !agent) {
        warnings.push(`同步历史跳过（${result.id}）：缺少目标路径或 Agent 信息`);
        continue;
      }
      if (seenPaths.has(targetPath)) continue;
      seenPaths.add(targetPath);
      const entry = await buildHistoryEntryFromFile(fs, targetPath, {
        agent,
        ...(instanceId ? { instanceId } : {}),
        cause: 'sync',
      });
      if (entry) {
        entries.push(entry);
      } else {
        warnings.push(`同步历史快照构建失败（${targetPath}）`);
      }
    }

    if (entries.length > 0) {
      const persisted = await persistHistoryEntries(fs, storage, entries, loaded.entries);
      added = persisted.added.length;
      warnings.push(...persisted.warnings);
    }
  } catch (error) {
    warnings.push(`同步历史写入失败：${errorMessage(error)}`);
  }
  return { added, warnings };
}
