import {
  appPaths,
  copyFile,
  createDir,
  readFileBytes,
  removeFile,
  statPath,
  writeFileAtomicBytes,
  writeTextFileAtomic,
} from '../../api/fs';
import type { SyncQueueItem } from './queue';

export interface SyncItemResult {
  id: string;
  skillName: string;
  status: 'created' | 'updated' | 'archived' | 'skipped' | 'failed';
  reason?: string;
}

export interface SyncOutcome {
  results: SyncItemResult[];
  backupDir: string;
  summary: {
    created: number;
    updated: number;
    archived: number;
    skipped: number;
    failed: number;
  };
}

export interface BackupEntry {
  action: 'update' | 'archive';
  skillName: string;
  originalPath: string;
  backupPath: string;
}

export interface SyncFsDeps {
  getManageSkillsDir: () => Promise<string>;
  readFileBytes: (path: string) => Promise<Uint8Array>;
  statPath: (path: string) => Promise<{ size: number; mtimeMs: number } | null>;
  createDir: (path: string) => Promise<void>;
  copyFile: (from: string, to: string) => Promise<void>;
  writeTextFileAtomic: (path: string, content: string) => Promise<void>;
  writeFileAtomicBytes: (path: string, content: Uint8Array) => Promise<void>;
  removeFile: (path: string) => Promise<void>;
}

const defaultDeps: SyncFsDeps = {
  async getManageSkillsDir() {
    const paths = await appPaths();
    return paths.manageSkillsDir;
  },
  readFileBytes,
  statPath,
  createDir,
  copyFile,
  writeTextFileAtomic,
  writeFileAtomicBytes,
  removeFile,
};

function safeName(path: string): string {
  const parts = path.split(/[\\/]+/).filter(Boolean);
  const dir = parts[parts.length - 2] ?? 'skill';
  const file = parts[parts.length - 1] ?? 'SKILL.md';
  return `${dir}-${file}`.replace(/[^\p{L}\p{N}._-]+/gu, '_');
}

/** 把任意字符串变成合法的单段文件名（Windows 禁止 `:` `\` `/` 等字符）。 */
function fileToken(value: string): string {
  return value.replace(/[^\p{L}\p{N}._-]+/gu, '_');
}

function joinPath(dir: string, ...parts: string[]): string {
  const sep = dir.includes('\\') ? '\\' : '/';
  return [dir.replace(/[\\/]+$/, ''), ...parts].join(sep);
}

function errorReason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 逐条执行同步队列。
 * - update：备份目标 → 增量写 manifest → 原子写入新内容；
 * - archive：备份目标 SKILL.md → 增量写 manifest → 才移除该 SKILL.md（不触碰父目录及附属文件）。
 * 每一步都先备份再变更；单条失败或中途中断不影响已写入的 manifest 与其它条目。
 */
export async function executeSyncQueue(
  items: SyncQueueItem[],
  onProgress: (done: number, total: number) => void,
  deps: SyncFsDeps = defaultDeps,
): Promise<SyncOutcome> {
  const manageSkillsDir = await deps.getManageSkillsDir();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = joinPath(manageSkillsDir, 'backups', stamp);
  const results: SyncItemResult[] = [];
  const entries: BackupEntry[] = [];

  const writeManifest = async () => {
    const manifest = {
      planId: `desktop-${stamp}`,
      createdAt: new Date().toISOString(),
      entries,
    };
    await deps.writeTextFileAtomic(
      joinPath(backupDir, 'manifest.json'),
      `${JSON.stringify(manifest, null, 2)}\n`,
    );
  };

  const backupTarget = async (index: number, item: SyncQueueItem, action: BackupEntry['action']) => {
    await deps.createDir(backupDir);
    const backupPath = joinPath(backupDir, `${index}-${fileToken(item.targetInstance)}-${safeName(item.targetPath)}`);
    await deps.copyFile(item.targetPath, backupPath);
    entries.push({ action, skillName: item.skillName, originalPath: item.targetPath, backupPath });
    await writeManifest();
  };

  for (const [index, item] of items.entries()) {
    if (item.action === 'skip') {
      results.push({ id: item.id, skillName: item.skillName, status: 'skipped' });
      onProgress(index + 1, items.length);
      continue;
    }

    try {
      if (item.action === 'archive') {
        const target = await deps.statPath(item.targetPath);
        if (!target) {
          results.push({ id: item.id, skillName: item.skillName, status: 'skipped', reason: '目标 SKILL.md 已不存在' });
        } else {
          await backupTarget(index, item, 'archive');
          await deps.removeFile(item.targetPath);
          results.push({ id: item.id, skillName: item.skillName, status: 'archived' });
        }
      } else {
        const content = await deps.readFileBytes(item.sourcePath);
        const target = await deps.statPath(item.targetPath);
        if (target) {
          await backupTarget(index, item, 'update');
        }
        await deps.writeFileAtomicBytes(item.targetPath, content);
        results.push({
          id: item.id,
          skillName: item.skillName,
          status: target ? 'updated' : 'created',
        });
      }
    } catch (error) {
      results.push({
        id: item.id,
        skillName: item.skillName,
        status: 'failed',
        reason: errorReason(error),
      });
    }
    onProgress(index + 1, items.length);
  }

  return {
    results,
    backupDir,
    summary: {
      created: results.filter((r) => r.status === 'created').length,
      updated: results.filter((r) => r.status === 'updated').length,
      archived: results.filter((r) => r.status === 'archived').length,
      skipped: results.filter((r) => r.status === 'skipped').length,
      failed: results.filter((r) => r.status === 'failed').length,
    },
  };
}
