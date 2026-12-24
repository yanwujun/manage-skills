import { sha256Hex } from '../utils/sha256.js';
import { isValidUtf8 } from '../utils/encoding.js';
import { baseName, dirName, isUnderPath, joinPath, normalizePath } from '../utils/path.js';
import type { FileSystem } from '../utils/fs.js';
import type { SyncPlan, SyncPlanItem } from './sync.js';

export type SyncItemOutcome = 'created' | 'updated' | 'skipped' | 'failed';

export interface SyncItemResult {
  id: string;
  skillName: string;
  status: SyncItemOutcome;
  reason?: string;
}

export interface BackupEntry {
  skillName: string;
  originalPath: string;
  backupPath: string;
  hash: string;
}

export interface BackupManifest {
  planId: string;
  createdAt: string;
  entries: BackupEntry[];
}

export interface SyncExecutionCounts {
  created: number;
  updated: number;
  skipped: number;
  failed: number;
}

export interface SyncExecutionReport {
  planId: string;
  backupDir?: string;
  results: SyncItemResult[];
  counts: SyncExecutionCounts;
}

export interface SyncExecuteOptions {
  /** 备份根目录（通常是 ~/.manage-skills/backups） */
  backupRoot: string;
  /** 允许写入的实例根目录；为空时仅做只读 hub 与路径归一校验 */
  allowedRoots?: string[];
  /** 只读 hub，任何目标都不得位于其下 */
  readOnlyHubs?: string[];
  /** 备份目录名（默认由时间生成） */
  timestamp?: string;
  /** 写入锁内容中的持有者标识（例如 CLI 传进程号） */
  lockOwner?: string;
  now?: Date;
}

function timestampOf(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `_${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`
  );
}

/** 选择尚未占用的备份目录名：同名目录已存在时依次追加 -2、-3…。 */
async function uniqueBackupDir(
  fs: FileSystem,
  backupRoot: string,
  baseName: string,
): Promise<string> {
  for (let suffix = 1; ; suffix += 1) {
    const name = suffix === 1 ? baseName : `${baseName}-${suffix}`;
    const candidate = joinPath(backupRoot, name);
    if (!(await fs.stat(candidate))) return candidate;
  }
}

function backupName(path: string, index: number): string {
  const parts = path.split(/[\\/]+/).filter(Boolean);
  const directory = parts[parts.length - 2] ?? 'skill';
  const file = parts[parts.length - 1] ?? 'SKILL.md';
  const clean = `${directory}-${file}`.replace(/[^\p{L}\p{N}._-]+/gu, '_');
  return `${index}-${clean}`;
}

async function hashOfFile(fs: FileSystem, path: string): Promise<string | null> {
  const stat = await fs.stat(path);
  if (!stat || !stat.isFile) return null;
  return sha256Hex(await fs.readFile(path));
}

/**
 * 解析真实路径：路径不存在时先解析最深的已存在祖先，再拼回剩余段；
 * 不依赖磁盘上路径必须存在。缺少 realpath 能力或解析失败时返回 null。
 */
async function canonicalPath(fs: FileSystem, path: string): Promise<string | null> {
  if (!fs.realpath) return null;
  const normalized = normalizePath(path);
  if (!normalized) return null;
  const direct = await fs.realpath(normalized);
  if (direct) return normalizePath(direct);
  const parent = dirName(normalized);
  if (parent === normalized) return normalized;
  const realParent = await canonicalPath(fs, parent);
  if (!realParent) return null;
  return normalizePath(joinPath(realParent, baseName(normalized)));
}

async function checkPathWithinRoots(
  fs: FileSystem,
  targetPath: string,
  roots: string[],
  label: string,
): Promise<string | null> {
  const normalized = normalizePath(targetPath);
  if (!normalized) return `${label}路径为空`;
  if (roots.length === 0) return `${label}未声明允许根目录，拒绝写入`;
  if (!roots.some((root) => isUnderPath(normalized, root))) {
    return `${label}不在已授权的实例目录内`;
  }
  const realTarget = await canonicalPath(fs, normalized);
  if (!realTarget) return `${label}真实路径无法解析，拒绝写入`;
  const realRoots = await Promise.all(roots.map((root) => canonicalPath(fs, root)));
  if (!realRoots.some((root) => root !== null && isUnderPath(realTarget, root))) {
    return `${label}真实路径不在已授权的实例目录内`;
  }
  return null;
}

async function gateError(
  fs: FileSystem,
  item: SyncPlanItem,
  options: SyncExecuteOptions,
  isSymbolicLink: boolean,
): Promise<string | null> {
  const target = normalizePath(item.targetPath);
  const readOnly = (options.readOnlyHubs ?? []).map((path) => normalizePath(path));
  if (readOnly.some((hub) => isUnderPath(target, hub))) return '目标位于只读 hub，拒绝写入';
  if (readOnly.length > 0) {
    const realTarget = await canonicalPath(fs, target);
    const realHubs = await Promise.all(readOnly.map((hub) => canonicalPath(fs, hub)));
    if (realTarget && realHubs.some((hub) => hub !== null && isUnderPath(realTarget, hub))) {
      return '目标位于只读 hub，拒绝写入';
    }
  }

  const allowed = (options.allowedRoots ?? []).map((path) => normalizePath(path));
  if (allowed.length > 0) {
    const error = await checkPathWithinRoots(fs, target, allowed, '目标');
    if (error) return error;
  }
  if (isSymbolicLink) return '目标是符号链接，拒绝覆盖';
  return null;
}

function countResults(results: SyncItemResult[]): SyncExecutionCounts {
  const counts: SyncExecutionCounts = { created: 0, updated: 0, skipped: 0, failed: 0 };
  for (const result of results) counts[result.status] += 1;
  return counts;
}

async function executeItem(
  fs: FileSystem,
  item: SyncPlanItem,
  options: SyncExecuteOptions,
  sourceRoots: string[],
  backupDir: string,
  backupIndex: number,
  appendBackup: (entry: BackupEntry) => Promise<void>,
): Promise<SyncItemResult> {
  const base = { id: item.id, skillName: item.skillName };
  try {
    if (!fs.lstat) return { ...base, status: 'failed', reason: '文件系统缺少 lstat 能力，拒绝执行' };
    const hasTargetHash =
      Object.prototype.hasOwnProperty.call(item, 'targetHash') && item.targetHash !== undefined;
    if (!hasTargetHash) {
      return { ...base, status: 'failed', reason: '计划条目缺少 targetHash，请重新生成计划' };
    }
    const expectedTargetHash = item.targetHash;
    if (expectedTargetHash !== null && typeof expectedTargetHash !== 'string') {
      return { ...base, status: 'failed', reason: '计划条目 targetHash 类型无效' };
    }

    const targetLstat = await fs.lstat(item.targetPath);
    const targetSymlink = Boolean(targetLstat?.isSymbolicLink);

    const gate = await gateError(fs, item, options, targetSymlink);
    if (gate) return { ...base, status: 'failed', reason: gate };

    const sourceError = await checkPathWithinRoots(fs, item.sourcePath, sourceRoots, '来源');
    if (sourceError) return { ...base, status: 'failed', reason: sourceError };

    const sourceHash = await hashOfFile(fs, item.sourcePath);
    if (sourceHash === null) return { ...base, status: 'failed', reason: '来源文件不存在' };
    if (sourceHash !== item.sourceHash) {
      return { ...base, status: 'skipped', reason: '来源文件在计划后被修改' };
    }

    const targetExists = Boolean(targetLstat?.isFile);
    if (targetExists) {
      if (expectedTargetHash === null) {
        return { ...base, status: 'skipped', reason: '目标在计划后出现，拒绝覆盖' };
      }
      if (expectedTargetHash.length === 0) {
        return { ...base, status: 'skipped', reason: '计划缺少有效的目标哈希，拒绝覆盖' };
      }
      const targetHash = await hashOfFile(fs, item.targetPath);
      if (targetHash === sourceHash) {
        return { ...base, status: 'skipped', reason: '目标已是最新' };
      }
      if (targetHash !== expectedTargetHash) {
        return { ...base, status: 'skipped', reason: '目标文件在计划后被修改' };
      }
    } else if (expectedTargetHash !== null) {
      return { ...base, status: 'skipped', reason: '目标在计划后不存在（文件已被移除）' };
    }

    const sourceBytes = await fs.readFile(item.sourcePath);
    if (!isValidUtf8(sourceBytes)) {
      return { ...base, status: 'failed', reason: '来源文件不是有效 UTF-8 编码' };
    }

    if (targetExists) {
      const oldBytes = await fs.readFile(item.targetPath);
      const backupPath = joinPath(backupDir, backupName(item.targetPath, backupIndex));
      await fs.mkdirp(backupDir);
      await fs.writeFileAtomic!(backupPath, oldBytes);
      await appendBackup({
        skillName: item.skillName,
        originalPath: item.targetPath,
        backupPath,
        hash: sha256Hex(oldBytes),
      });
    }

    await fs.mkdirp(dirName(item.targetPath));
    if (item.linkMode === 'symlink') {
      if (!fs.symlink) throw new Error('当前环境不支持符号链接落地；请改用 copy 模式');
      if (targetExists) await fs.removeFile?.(item.targetPath);
      await fs.symlink(item.sourcePath, item.targetPath);
    } else {
      await fs.writeFileAtomic!(item.targetPath, sourceBytes);
    }
    return { ...base, status: targetExists ? 'updated' : 'created' };
  } catch (error) {
    return {
      ...base,
      status: 'failed',
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * 执行同步计划：
 * - 单条失败不影响其余条目；
 * - 覆盖前写入时间戳备份目录并增量更新 manifest；
 * - 执行期间持有独占锁文件，防止并发写同一目标。
 */
export async function executeSyncPlan(
  fs: FileSystem,
  plan: SyncPlan,
  options: SyncExecuteOptions,
): Promise<SyncExecutionReport> {
  if (!fs.lstat || !fs.realpath) {
    throw new Error('文件系统缺少 lstat/realpath 能力，拒绝执行同步（无法保证路径与符号链接安全）');
  }
  if (!fs.writeTextFileExclusive) {
    throw new Error('文件系统缺少独占创建能力，拒绝执行同步（无法保证执行锁原子性）');
  }
  if (!fs.writeFileAtomic) {
    throw new Error('文件系统缺少字节级原子写入能力，拒绝执行同步（无法保证备份与写入的字节保真）');
  }

  const now = options.now ?? new Date();
  const backupBaseName = options.timestamp ?? timestampOf(now);
  const lockPath = joinPath(options.backupRoot, '.lock');
  const sourceRoots = [...(options.allowedRoots ?? []), plan.hubRoot]
    .map((path) => normalizePath(path))
    .filter(Boolean);

  await fs.mkdirp(options.backupRoot);
  const lockContent = JSON.stringify({
    acquiredAt: now.toISOString(),
    ...(options.lockOwner ? { owner: options.lockOwner } : {}),
  });
  const acquired = await fs.writeTextFileExclusive(lockPath, lockContent);
  if (!acquired) {
    throw new Error('已有同步任务在执行（检测到锁文件）；如确认无任务，请删除 .lock 后重试');
  }
  const backupDir = await uniqueBackupDir(fs, options.backupRoot, backupBaseName);

  const results: SyncItemResult[] = [];
  const entries: BackupEntry[] = [];
  const writeManifest = async (): Promise<void> => {
    if (entries.length === 0) return;
    const manifest: BackupManifest = { planId: plan.id, createdAt: now.toISOString(), entries };
    await fs.mkdirp(backupDir);
    await fs.writeTextFileAtomic(
      joinPath(backupDir, 'manifest.json'),
      `${JSON.stringify(manifest, null, 2)}\n`,
    );
  };

  try {
    for (const item of plan.items) {
      if (item.status !== 'pending') {
        results.push({
          id: item.id,
          skillName: item.skillName,
          status: 'skipped',
          reason: item.status === 'conflict' ? '冲突尚未选择' : '已标记跳过',
        });
        continue;
      }
      results.push(
        await executeItem(fs, item, options, sourceRoots, backupDir, entries.length, async (entry) => {
          entries.push(entry);
          await writeManifest();
        }),
      );
    }
    if (entries.length > 0) await writeManifest();
  } finally {
    await fs.removeFile?.(lockPath);
  }

  return {
    planId: plan.id,
    ...(entries.length > 0 ? { backupDir } : {}),
    results,
    counts: countResults(results),
  };
}

export interface RestoreOptions {
  skillName?: string;
  /** 允许恢复写入的目标根目录（必填；空数组时全部条目失败） */
  allowedRoots: string[];
  now?: Date;
}

export interface RestoreResult {
  path: string;
  status: 'restored' | 'failed';
  reason?: string;
}

export interface RestoreReport {
  results: RestoreResult[];
  restored: number;
  failed: number;
}

function failure(path: string, reason: string): RestoreResult {
  return { path, status: 'failed', reason };
}

/**
 * 恢复备份：先校验清单中每条路径的归属与备份内容 hash，再在恢复前把当前状态
 * 二次备份到 `<备份目录>/pre-restore/<时间戳>/`，避免「恢复本身造成丢失」。
 */
export async function restoreBackup(
  fs: FileSystem,
  backupDir: string,
  manifest: BackupManifest,
  options: RestoreOptions = { allowedRoots: [] },
): Promise<RestoreReport> {
  if (!manifest || !Array.isArray(manifest.entries)) {
    throw new Error('备份清单格式不正确：entries 必须是数组');
  }
  if (!fs.lstat || !fs.realpath) {
    throw new Error('文件系统缺少 lstat/realpath 能力，拒绝恢复');
  }
  if (!fs.writeFileAtomic) {
    throw new Error('文件系统缺少字节级原子写入能力，拒绝恢复');
  }

  const normalizedBackupDir = normalizePath(backupDir);
  const realBackupDir = await canonicalPath(fs, normalizedBackupDir);
  const allowedRoots = (options.allowedRoots ?? []).map((root) => normalizePath(root)).filter(Boolean);
  const realAllowedRoots = await Promise.all(
    allowedRoots.map((root) => canonicalPath(fs, root)),
  );
  const entries = options.skillName
    ? manifest.entries.filter((entry) => entry.skillName === options.skillName)
    : manifest.entries;
  const preRestoreDir = joinPath(
    normalizedBackupDir,
    'pre-restore',
    timestampOf(options.now ?? new Date()),
  );

  const results: RestoreResult[] = [];
  for (const [index, entry] of entries.entries()) {
    const originalPath = typeof entry?.originalPath === 'string' ? entry.originalPath : '';
    try {
      if (!originalPath) {
        results.push(failure('', '备份条目缺少 originalPath'));
        continue;
      }
      if (!realBackupDir) {
        results.push(failure(originalPath, '无法解析备份目录真实路径'));
        continue;
      }
      if (typeof entry.backupPath !== 'string' || !entry.backupPath) {
        results.push(failure(originalPath, '备份条目缺少 backupPath'));
        continue;
      }
      if (typeof entry.hash !== 'string' || !entry.hash) {
        results.push(failure(originalPath, '备份条目缺少 hash'));
        continue;
      }

      const backupPath = normalizePath(entry.backupPath);
      if (!isUnderPath(backupPath, normalizedBackupDir)) {
        results.push(failure(originalPath, '备份文件路径不在备份目录内，拒绝读取'));
        continue;
      }
      const realBackupPath = await canonicalPath(fs, backupPath);
      if (!realBackupPath || !isUnderPath(realBackupPath, realBackupDir)) {
        results.push(failure(originalPath, '备份文件真实路径不在备份目录内，拒绝读取'));
        continue;
      }
      const backupStat = await fs.lstat(backupPath);
      if (!backupStat?.isFile) {
        results.push(failure(originalPath, '备份文件不存在或不是常规文件'));
        continue;
      }

      if (allowedRoots.length === 0) {
        results.push(failure(originalPath, '未声明允许恢复的目标根目录，拒绝写入'));
        continue;
      }
      if (!allowedRoots.some((root) => isUnderPath(originalPath, root))) {
        results.push(failure(originalPath, '恢复目标路径不在允许根目录内，拒绝写入'));
        continue;
      }
      const originalStat = await fs.lstat(originalPath);
      if (originalStat?.isSymbolicLink) {
        results.push(failure(originalPath, '恢复目标是符号链接，拒绝覆盖'));
        continue;
      }
      const realOriginalPath = await canonicalPath(fs, originalPath);
      if (
        !realOriginalPath ||
        !realAllowedRoots.some((root) => root !== null && isUnderPath(realOriginalPath, root))
      ) {
        results.push(failure(originalPath, '恢复目标真实路径不在允许根目录内，拒绝写入'));
        continue;
      }

      const backupBytes = await fs.readFile(backupPath);
      const backupHash = sha256Hex(backupBytes);
      if (backupHash !== entry.hash) {
        results.push(failure(originalPath, '备份内容 hash 与清单不一致，拒绝恢复'));
        continue;
      }

      const current = await fs.stat(originalPath);
      if (current?.isFile) {
        const currentBytes = await fs.readFile(originalPath);
        await fs.mkdirp(preRestoreDir);
        await fs.writeFileAtomic(
          joinPath(preRestoreDir, backupName(originalPath, index)),
          currentBytes,
        );
      }
      await fs.mkdirp(dirName(originalPath));
      await fs.writeFileAtomic(originalPath, backupBytes);
      results.push({ path: originalPath, status: 'restored' });
    } catch (error) {
      results.push(
        failure(
          originalPath,
          error instanceof Error ? error.message : String(error),
        ),
      );
    }
  }

  return {
    results,
    restored: results.filter((item) => item.status === 'restored').length,
    failed: results.filter((item) => item.status === 'failed').length,
  };
}

/** 显式删除单个目标：先备份再移除，不做自动删除。 */
export async function pruneSkill(
  fs: FileSystem,
  targetPath: string,
  options: { backupRoot: string; now?: Date },
): Promise<{ pruned: boolean; backupPath?: string }> {
  const stat = await fs.stat(targetPath);
  if (!stat?.isFile) return { pruned: false };

  if (!fs.writeFileAtomic) {
    throw new Error('文件系统缺少字节级原子写入能力，拒绝删除（无法保真备份）');
  }
  const backupDir = joinPath(options.backupRoot, `prune-${timestampOf(options.now ?? new Date())}`);
  const backupPath = joinPath(backupDir, backupName(targetPath, 0));
  await fs.mkdirp(backupDir);
  await fs.writeFileAtomic(backupPath, await fs.readFile(targetPath));
  await fs.removeFile?.(targetPath);
  return { pruned: true, backupPath };
}
