import { pruneBackups } from '@manage-skills/core';
import { createNodeFs } from '../io/node-fs.js';
import { createPlatformEnv } from '../io/env.js';
import { backupsDir } from '../io/paths.js';

export interface BackupPruneOptions {
  keep?: string;
  dryRun?: boolean;
  json?: boolean;
}

/** 清理 ~/.manage-skills/backups 下的旧备份；默认只保留最近 50 份。 */
export async function runBackupPrune(options: BackupPruneOptions): Promise<number> {
  const keep = options.keep === undefined ? 50 : Number(options.keep);
  if (!Number.isInteger(keep) || keep < 1) {
    console.error('--keep 必须是正整数');
    return 1;
  }

  const env = createPlatformEnv();
  const fs = createNodeFs();

  try {
    const result = await pruneBackups(fs, backupsDir(env.homedir), keep, {
      dryRun: Boolean(options.dryRun),
    });

    if (options.json) {
      console.log(JSON.stringify(result, null, 2));
      return 0;
    }
    if (result.total === 0) {
      console.log('没有可清理的备份');
      return 0;
    }

    console.log(`备份共 ${result.total} 份，保留最近 ${result.kept.length} 份`);
    if (result.removed.length === 0) {
      console.log('无需清理');
      return 0;
    }
    const prefix = options.dryRun ? '[dry-run] 将删除' : '已删除';
    for (const name of result.removed) console.log(`${prefix} ${name}`);
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}