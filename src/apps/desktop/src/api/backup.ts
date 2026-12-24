import { isSyncBackupName, pruneBackups, type PruneBackupsResult } from '@manage-skills/core';
import { createDesktopFs } from './adapter';
import { appPaths, readDir, statPath } from './fs';

export interface BackupInfo {
  name: string;
  path: string;
  mtimeMs: number;
  fileCount: number;
}

export async function backupRoot(): Promise<string> {
  const paths = await appPaths();
  return `${paths.manageSkillsDir.replace(/[\\/]+$/, '')}/backups`;
}

/** 列出 ~/.manage-skills/backups 下的同步备份目录（排除 promote/prune/未知目录）。 */
export async function listBackups(): Promise<BackupInfo[]> {
  const root = await backupRoot();
  let entries;
  try {
    entries = await readDir(root);
  } catch {
    return [];
  }
  const dirs = entries.filter((entry) => entry.isDirectory && isSyncBackupName(entry.name));
  const infos = await Promise.all(
    dirs.map(async (entry) => {
      const path = `${root}/${entry.name}`;
      const stat = await statPath(path);
      let fileCount = 0;
      try {
        fileCount = (await readDir(path)).filter((item) => item.isFile).length;
      } catch {
        // 单个备份目录不可读时只显示名称，不影响列表
      }
      return { name: entry.name, path, mtimeMs: stat?.mtimeMs ?? 0, fileCount };
    }),
  );
  return infos.sort((a, b) => b.name.localeCompare(a.name));
}

/** 按目录名（时间戳）倒序保留最近 keep 份；dryRun=false 时真正删除。 */
export async function pruneDesktopBackups(
  keep: number,
  dryRun: boolean,
): Promise<PruneBackupsResult> {
  return pruneBackups(createDesktopFs(), await backupRoot(), keep, { dryRun });
}