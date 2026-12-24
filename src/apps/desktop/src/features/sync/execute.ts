import { isUnderPath, normalizePath, sha256Hex } from '@manage-skills/core';
import {
  appPaths,
  copyFile,
  createDir,
  readFileBytes,
  removeFile,
  statPath,
  writeFileAtomicBytes,
  writeTextFileAtomic,
  writeTextFileExclusive,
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
  hash: string;
}

export interface SyncFsStat {
  size: number;
  mtimeMs: number;
  isFile?: boolean;
  isSymbolicLink?: boolean;
}

export interface SyncFsDeps {
  getManageSkillsDir: () => Promise<string>;
  readFileBytes: (path: string) => Promise<Uint8Array>;
  statPath: (path: string) => Promise<SyncFsStat | null>;
  createDir: (path: string) => Promise<void>;
  copyFile: (from: string, to: string) => Promise<void>;
  writeTextFileAtomic: (path: string, content: string) => Promise<void>;
  writeFileAtomicBytes: (path: string, content: Uint8Array) => Promise<void>;
  writeTextFileExclusive: (path: string, content: string) => Promise<boolean>;
  removeFile: (path: string) => Promise<void>;
}

const defaultDeps: SyncFsDeps = {
  async getManageSkillsDir() {
    const paths = await appPaths();
    return paths.manageSkillsDir;
  },
  readFileBytes,
  async statPath(path: string) {
    const stat = await statPath(path);
    return stat
      ? {
          size: stat.size,
          mtimeMs: stat.mtimeMs,
          isFile: stat.isFile,
          isSymbolicLink: stat.isSymlink,
        }
      : null;
  },
  createDir,
  copyFile,
  writeTextFileAtomic,
  writeFileAtomicBytes,
  writeTextFileExclusive,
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

function targetHashFieldError(item: SyncQueueItem): string | null {
  if (
    !Object.prototype.hasOwnProperty.call(item, 'targetHash') ||
    (item as { targetHash?: unknown }).targetHash === undefined
  ) {
    return '计划条目缺少 targetHash，请重新生成计划';
  }
  const value: unknown = item.targetHash;
  if (value !== null && typeof value !== 'string') {
    return '计划条目 targetHash 类型无效';
  }
  return null;
}

function checkPaths(item: SyncQueueItem, manageSkillsDir: string): string | null {
  const source = normalizePath(item.sourcePath);
  const target = normalizePath(item.targetPath);
  const sourceRoot = normalizePath(item.sourceRoot ?? '');
  const targetRoot = normalizePath(item.targetRoot ?? '');
  if (!sourceRoot) return '缺少来源根目录，拒绝执行';
  if (!targetRoot) return '缺少目标根目录，拒绝执行';
  if (!isUnderPath(source, sourceRoot)) return '来源路径不在来源根目录内，拒绝执行';
  if (!isUnderPath(target, targetRoot)) return '目标路径不在目标根目录内，拒绝执行';
  const sourceCache = normalizePath(joinPath(manageSkillsDir, 'cache', 'sources'));
  if (isUnderPath(target, sourceCache)) return '目标位于只读源缓存，拒绝写入';
  return null;
}

/**
 * 逐条执行同步队列。
 * - 获取与 CLI 共用的 `backups/.lock` 独占锁，失败或异常时释放；
 * - 每条执行前校验路径根、符号链接、来源/目标 hash 与只读源缓存；
 * - update：备份目标 → 增量写 manifest（含 hash）→ 原子写入新内容；
 * - archive：备份目标 SKILL.md → 增量写 manifest → 才移除该 SKILL.md（不触碰父目录及附属文件）。
 * 每一步都先备份再变更；单条失败或中途中断不影响已写入的 manifest 与其它条目。
 */
export async function executeSyncQueue(
  items: SyncQueueItem[],
  onProgress: (done: number, total: number) => void,
  deps: SyncFsDeps = defaultDeps,
): Promise<SyncOutcome> {
  if (typeof deps.writeTextFileExclusive !== 'function') {
    throw new Error('文件系统缺少独占创建能力，拒绝执行同步（无法保证执行锁原子性）');
  }
  const manageSkillsDir = await deps.getManageSkillsDir();
  const backupRoot = joinPath(manageSkillsDir, 'backups');
  await deps.createDir(backupRoot);
  const lockPath = joinPath(backupRoot, '.lock');
  const acquired = await deps.writeTextFileExclusive(
    lockPath,
    JSON.stringify({ acquiredAt: new Date().toISOString(), owner: 'desktop' }),
  );
  if (!acquired) {
    throw new Error('已有同步任务在执行（检测到锁文件）；如确认无任务，请删除 .lock 后重试');
  }

  try {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupDir = joinPath(backupRoot, stamp);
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

    const backupTarget = async (
      index: number,
      item: SyncQueueItem,
      action: BackupEntry['action'],
      content: Uint8Array,
    ) => {
      await deps.createDir(backupDir);
      const backupPath = joinPath(
        backupDir,
        `${index}-${fileToken(item.targetInstance)}-${safeName(item.targetPath)}`,
      );
      await deps.writeFileAtomicBytes(backupPath, content);
      entries.push({
        action,
        skillName: item.skillName,
        originalPath: item.targetPath,
        backupPath,
        hash: sha256Hex(content),
      });
      await writeManifest();
    };

    for (const [index, item] of items.entries()) {
      if (item.action === 'skip') {
        results.push({ id: item.id, skillName: item.skillName, status: 'skipped' });
        onProgress(index + 1, items.length);
        continue;
      }

      try {
        const hashError = targetHashFieldError(item);
        const pathError = checkPaths(item, manageSkillsDir);
        if (hashError) {
          results.push({
            id: item.id,
            skillName: item.skillName,
            status: 'failed',
            reason: hashError,
          });
        } else if (pathError) {
          results.push({
            id: item.id,
            skillName: item.skillName,
            status: 'failed',
            reason: pathError,
          });
        } else if (item.action === 'archive') {
          const target = await deps.statPath(item.targetPath);
          if (!target) {
            results.push({
              id: item.id,
              skillName: item.skillName,
              status: 'skipped',
              reason: '目标 SKILL.md 已不存在',
            });
          } else if (target.isSymbolicLink) {
            results.push({
              id: item.id,
              skillName: item.skillName,
              status: 'failed',
              reason: '目标是符号链接，拒绝覆盖',
            });
          } else if (target.isFile === false) {
            results.push({
              id: item.id,
              skillName: item.skillName,
              status: 'failed',
              reason: '目标不是常规文件，拒绝覆盖',
            });
          } else {
            const expectedTargetHash = item.targetHash;
            if (expectedTargetHash === null || expectedTargetHash.length === 0) {
              results.push({
                id: item.id,
                skillName: item.skillName,
                status: 'skipped',
                reason: '计划缺少有效的目标哈希或目标在计划后变化，拒绝归档',
              });
            } else {
              const targetBytes = await deps.readFileBytes(item.targetPath);
              const targetHash = sha256Hex(targetBytes);
              if (targetHash !== expectedTargetHash) {
                results.push({
                  id: item.id,
                  skillName: item.skillName,
                  status: 'skipped',
                  reason: '目标文件在计划后被修改',
                });
              } else {
                await backupTarget(index, item, 'archive', targetBytes);
                await deps.removeFile(item.targetPath);
                results.push({ id: item.id, skillName: item.skillName, status: 'archived' });
              }
            }
          }
        } else {
          const content = await deps.readFileBytes(item.sourcePath);
          const sourceHash = sha256Hex(content);
          if (sourceHash !== item.sourceHash) {
            results.push({
              id: item.id,
              skillName: item.skillName,
              status: 'skipped',
              reason: '来源文件在计划后被修改',
            });
          } else {
            const target = await deps.statPath(item.targetPath);
            if (target?.isSymbolicLink) {
              results.push({
                id: item.id,
                skillName: item.skillName,
                status: 'failed',
                reason: '目标是符号链接，拒绝覆盖',
              });
            } else if (target && target.isFile === false) {
              results.push({
                id: item.id,
                skillName: item.skillName,
                status: 'failed',
                reason: '目标不是常规文件，拒绝覆盖',
              });
            } else {
              const expectedTargetHash = item.targetHash;
              const targetExists = Boolean(target);
              if (targetExists) {
                if (expectedTargetHash === null) {
                  results.push({
                    id: item.id,
                    skillName: item.skillName,
                    status: 'skipped',
                    reason: '目标在计划后出现，拒绝覆盖',
                  });
                  onProgress(index + 1, items.length);
                  continue;
                }
                if (expectedTargetHash.length === 0) {
                  results.push({
                    id: item.id,
                    skillName: item.skillName,
                    status: 'skipped',
                    reason: '计划缺少有效的目标哈希，拒绝覆盖',
                  });
                  onProgress(index + 1, items.length);
                  continue;
                }
                const targetBytes = await deps.readFileBytes(item.targetPath);
                const targetHash = sha256Hex(targetBytes);
                if (targetHash === sourceHash) {
                  results.push({
                    id: item.id,
                    skillName: item.skillName,
                    status: 'skipped',
                    reason: '目标已是最新',
                  });
                  onProgress(index + 1, items.length);
                  continue;
                }
                if (targetHash !== expectedTargetHash) {
                  results.push({
                    id: item.id,
                    skillName: item.skillName,
                    status: 'skipped',
                    reason: '目标文件在计划后被修改',
                  });
                  onProgress(index + 1, items.length);
                  continue;
                }
                await backupTarget(index, item, 'update', targetBytes);
              } else if (expectedTargetHash !== null) {
                results.push({
                  id: item.id,
                  skillName: item.skillName,
                  status: 'skipped',
                  reason: '目标在计划后不存在（文件已被移除）',
                });
                onProgress(index + 1, items.length);
                continue;
              }
              await deps.writeFileAtomicBytes(item.targetPath, content);
              results.push({
                id: item.id,
                skillName: item.skillName,
                status: targetExists ? 'updated' : 'created',
              });
            }
          }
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
  } finally {
    try {
      await deps.removeFile(lockPath);
    } catch {
      // 释放锁失败不覆盖主流程错误
    }
  }
}
