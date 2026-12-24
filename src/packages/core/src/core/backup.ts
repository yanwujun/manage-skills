import { joinPath } from '../utils/path.js';
import type { FileSystem } from '../utils/fs.js';

/** 同步备份目录名：以年月日时间戳开头，排除 promote-* / prune-* / .lock 等目录。 */
export function isSyncBackupName(name: string): boolean {
  return /^\d{4}[-_]?\d{2}[-_]?\d{2}/.test(name);
}

export interface PruneBackupsOptions {
  dryRun?: boolean;
}

export interface PruneBackupsResult {
  /** 清理前的同步备份目录总数（不含 promote/prune/未知目录） */
  total: number;
  /** 保留的同步备份目录名（按名称倒序，最新在前） */
  kept: string[];
  /** 删除或将要删除的同步备份目录名 */
  removed: string[];
  dryRun: boolean;
}

/**
 * 按目录名（时间戳）倒序保留最近 keep 份同步备份，其余删除。
 * promote/prune/未知目录不参与计数，也永远不会被清理。
 * 默认只计算不删除；dryRun=false 时才实际删除。备份目录缺失时视为空，不报错。
 */
export async function pruneBackups(
  fs: FileSystem,
  backupRoot: string,
  keep = 50,
  options: PruneBackupsOptions = {},
): Promise<PruneBackupsResult> {
  if (!Number.isInteger(keep) || keep < 1) {
    throw new Error('keep 必须是正整数');
  }

  const stat = await fs.stat(backupRoot);
  if (!stat?.isDirectory) {
    return { total: 0, kept: [], removed: [], dryRun: Boolean(options.dryRun) };
  }

  const entries = await fs.readDir(backupRoot);
  const names = entries
    .filter((entry) => entry.isDirectory && isSyncBackupName(entry.name))
    .map((entry) => entry.name)
    .sort()
    .reverse();

  const kept = names.slice(0, keep);
  const stale = names.slice(keep);
  if (!options.dryRun && stale.length > 0) {
    if (!fs.removeDir) {
      throw new Error('当前文件系统不支持删除备份目录');
    }
    for (const name of stale) {
      await fs.removeDir(joinPath(backupRoot, name));
    }
  }

  return {
    total: names.length,
    kept,
    removed: stale,
    dryRun: Boolean(options.dryRun),
  };
}