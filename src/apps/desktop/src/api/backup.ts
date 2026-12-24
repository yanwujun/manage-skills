import {
  discoverInstances,
  isSyncBackupName,
  isUnderPath,
  joinPath,
  loadConfig,
  normalizePath,
  pruneBackups,
  resolveScanRoots,
  restoreBackup,
  type BackupManifest,
  type FileSystem,
  type PlatformEnv,
  type PruneBackupsResult,
  type RestoreReport,
} from '@manage-skills/core';
import { createDesktopFs } from './adapter';
import {
  appPaths,
  createDir,
  listAllowedRoots,
  readDir,
  readTextFile,
  removeFile,
  statPath,
  writeTextFileExclusive,
  type AppPaths,
} from './fs';

export interface BackupInfo {
  name: string;
  path: string;
  mtimeMs: number;
  fileCount: number;
}

/** 桌面端同步备份 manifest 条目；CLI 生成的清单可能不带 action 字段。 */
export interface DesktopBackupEntry {
  action?: 'update' | 'archive';
  skillName: string;
  originalPath: string;
  backupPath: string;
  hash: string;
}

export interface DesktopBackupManifest {
  planId?: string;
  createdAt?: string;
  entries: DesktopBackupEntry[];
}

export interface RestoreScopeSummary {
  /** 去重后的技能名（按字典序） */
  skills: string[];
  /** 本次恢复范围覆盖的条目数 */
  entryCount: number;
  /** 是否覆盖清单全部条目（未按单技能过滤） */
  isFull: boolean;
}

export interface RestoreDesktopOptions {
  skillName?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function backupRoot(): Promise<string> {
  const paths = await appPaths();
  return `${paths.manageSkillsDir.replace(/[\\/]+$/, '')}/backups`;
}

function assertBackupName(name: string): void {
  if (
    typeof name !== 'string' ||
    name.length === 0 ||
    name === '.' ||
    name === '..' ||
    name.includes('/') ||
    name.includes('\\') ||
    name.includes('..') ||
    !isSyncBackupName(name)
  ) {
    throw new Error(
      `非法备份名：${JSON.stringify(name)}（须为 backups 下的同步时间戳目录名，且不能包含路径分隔符）`,
    );
  }
}

async function backupDirFor(name: string): Promise<string> {
  assertBackupName(name);
  return joinPath(await backupRoot(), name);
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

/**
 * 读取并校验同步备份清单：
 * - 备份名必须是时间戳目录名且不含路径分隔符/..；
 * - manifest.json 必须可解析且 entries 为数组；
 * - 每条 backupPath 必须位于当前备份目录内。
 */
export async function readBackupManifest(name: string): Promise<DesktopBackupManifest> {
  const backupDir = await backupDirFor(name);
  const manifestPath = joinPath(backupDir, 'manifest.json');
  let text: string;
  try {
    text = await readTextFile(manifestPath);
  } catch (error) {
    throw new Error(
      `无法读取备份清单：${error instanceof Error ? error.message : String(error)}`,
    );
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new Error(`备份清单不是有效 JSON：${error instanceof Error ? error.message : String(error)}`);
  }
  if (!isRecord(raw)) {
    throw new Error('备份清单格式不正确：顶层必须是对象');
  }
  if (!Array.isArray(raw.entries)) {
    throw new Error('备份清单格式不正确：entries 必须是数组');
  }

  const normalizedBackupDir = normalizePath(backupDir);
  const entries: DesktopBackupEntry[] = [];
  for (const [index, item] of raw.entries.entries()) {
    const label = `备份清单第 ${index + 1} 条`;
    if (!isRecord(item)) {
      throw new Error(`${label}格式不正确：必须是对象`);
    }
    const skillName = item.skillName;
    const originalPath = item.originalPath;
    const backupPath = item.backupPath;
    const hash = item.hash;
    const action = item.action;
    if (typeof skillName !== 'string' || skillName.trim().length === 0) {
      throw new Error(`${label}缺少有效的 skillName`);
    }
    if (typeof originalPath !== 'string' || originalPath.length === 0) {
      throw new Error(`${label}缺少 originalPath`);
    }
    if (typeof backupPath !== 'string' || backupPath.length === 0) {
      throw new Error(`${label}缺少 backupPath`);
    }
    if (typeof hash !== 'string' || hash.length === 0) {
      throw new Error(`${label}缺少 hash`);
    }
    if (action !== undefined && action !== 'update' && action !== 'archive') {
      throw new Error(`${label}的 action 非法：${String(action)}`);
    }
    if (!isUnderPath(normalizePath(backupPath), normalizedBackupDir)) {
      throw new Error(`${label}的 backupPath 不在当前备份目录内，拒绝读取`);
    }
    entries.push({
      ...(action ? { action } : {}),
      skillName,
      originalPath,
      backupPath,
      hash,
    });
  }

  return {
    ...(typeof raw.planId === 'string' ? { planId: raw.planId } : {}),
    ...(typeof raw.createdAt === 'string' ? { createdAt: raw.createdAt } : {}),
    entries,
  };
}

/** 汇总恢复范围：去重技能名、条目数以及是否为全量。 */
export function summarizeRestoreScope(
  manifest: DesktopBackupManifest,
  skillName?: string,
): RestoreScopeSummary {
  const skills = [...new Set(manifest.entries.map((entry) => entry.skillName))].sort();
  const scoped = skillName
    ? manifest.entries.filter((entry) => entry.skillName === skillName)
    : manifest.entries;
  return {
    skills,
    entryCount: scoped.length,
    isFull: !skillName,
  };
}

/**
 * 恢复目标的允许根：仅来自 appPaths、配置扫描根与桌面已授权根，绝不从 manifest 推导。
 */
async function trustedRestoreRoots(fs: FileSystem, paths: AppPaths): Promise<string[]> {
  const env: PlatformEnv = {
    platform: 'win32',
    homedir: paths.home,
    pathExists: () => true,
  };
  const loadedConfig = await loadConfig(fs, paths.config);
  const resolved = resolveScanRoots(discoverInstances(env, {}), loadedConfig.config, env);
  const roots = [
    ...resolved.instances.map((instance) => instance.root),
    ...(await listAllowedRoots()),
  ];
  const seen = new Set<string>();
  const deduped: string[] = [];
  for (const root of roots) {
    if (typeof root !== 'string' || root.length === 0) continue;
    const key = normalizePath(root).toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    deduped.push(root);
  }
  return deduped;
}

/**
 * 恢复专用 mkdirp：
 * - 目录已存在直接跳过；
 * - 仅在 ~/.manage-skills 内允许 createDir（pre-restore 目录）；
 * - 其它缺失父目录明确报错，避免越界创建。
 */
function createRestoreFs(base: FileSystem, manageSkillsDir: string): FileSystem {
  const manageRoot = normalizePath(manageSkillsDir);
  return {
    ...base,
    async mkdirp(path) {
      const normalized = normalizePath(path);
      const stat = await base.stat(normalized).catch(() => null);
      if (stat?.isDirectory) return;
      if (stat) {
        throw new Error(`恢复目标父目录不是目录，无法创建：${normalized}`);
      }
      if (!isUnderPath(normalized, manageRoot)) {
        throw new Error('恢复目标父目录不存在或不在可创建范围');
      }
      await createDir(normalized);
    },
  };
}

function toCoreManifest(manifest: DesktopBackupManifest): BackupManifest {
  return {
    planId: manifest.planId ?? '',
    createdAt: manifest.createdAt ?? '',
    entries: manifest.entries.map((entry) => ({
      skillName: entry.skillName,
      originalPath: entry.originalPath,
      backupPath: entry.backupPath,
      hash: entry.hash,
    })),
  };
}

/**
 * 从同步备份恢复（全量或按单技能）。
 * 复用 core restoreBackup 的路径/hash/符号链接校验与 pre-restore 备份；
 * 恢复期间持有 backups/.lock 独占锁，finally 释放。
 */
export async function restoreDesktopBackup(
  name: string,
  options: RestoreDesktopOptions = {},
): Promise<RestoreReport> {
  const paths = await appPaths();
  const baseFs = createDesktopFs();
  const backupDir = await backupDirFor(name);
  const manifest = await readBackupManifest(name);
  const allowedRoots = await trustedRestoreRoots(baseFs, paths);
  const restoreFs = createRestoreFs(baseFs, paths.manageSkillsDir);

  const lockPath = joinPath(await backupRoot(), '.lock');
  const acquired = await writeTextFileExclusive(
    lockPath,
    JSON.stringify({ acquiredAt: new Date().toISOString(), owner: 'desktop-restore' }),
  );
  if (!acquired) {
    throw new Error('已有同步任务在执行（检测到锁文件）；如确认无任务，请删除 .lock 后重试');
  }

  try {
    return await restoreBackup(restoreFs, backupDir, toCoreManifest(manifest), {
      allowedRoots,
      ...(options.skillName ? { skillName: options.skillName } : {}),
    });
  } finally {
    try {
      await removeFile(lockPath);
    } catch {
      // 释放锁失败不覆盖主流程结果
    }
  }
}
