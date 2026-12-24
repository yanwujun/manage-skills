import {
  dirName,
  joinPath,
  baseName,
  normalizePath,
  isUnderPath,
  isSamePath,
  isSafeSkillName,
  assertSafeSkillName,
} from '../utils/path.js';
import type { FileSystem, FileSystemReader } from '../utils/fs.js';
import type { SkillRecord, TargetRepoConfig } from '../types/index.js';
import type { GitRunner } from './hub.js';
import { sourceIdFor } from './source.js';

export const PROMOTIONS_FILE_NAME = 'promotions.json';
export const PROMOTIONS_VERSION = 1;

export interface PromotionLedgerEntry {
  skillName: string;
  sourceId: string;
  /** 相对目标仓库根的路径，例如 `kept/pdf-helper` */
  relativeDir: string;
  contentHash: string;
  promotedAt: string;
}

export interface PromotionLedger {
  version: number;
  entries: PromotionLedgerEntry[];
}

export interface LoadPromotionsResult {
  ledger: PromotionLedger;
  error?: string;
}

function emptyLedger(): PromotionLedger {
  return { version: PROMOTIONS_VERSION, entries: [] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 读取提升台账；文件不存在时返回空台账。 */
export async function loadPromotions(
  fs: FileSystemReader,
  path: string,
): Promise<LoadPromotionsResult> {
  const stat = await fs.stat(path);
  if (!stat || !stat.isFile) return { ledger: emptyLedger() };
  try {
    const data: unknown = JSON.parse(await fs.readTextFile(path));
    if (!isRecord(data)) return { ledger: emptyLedger(), error: 'promotions.json 顶层必须是对象' };
    if (data['version'] !== PROMOTIONS_VERSION) {
      return { ledger: emptyLedger(), error: `不支持的 promotions 版本：${String(data['version'])}` };
    }
    const entries: PromotionLedgerEntry[] = [];
    if (Array.isArray(data['entries'])) {
      for (const item of data['entries']) {
        if (!isRecord(item)) continue;
        const skillName = typeof item['skillName'] === 'string' ? item['skillName'] : '';
        const sourceId = typeof item['sourceId'] === 'string' ? item['sourceId'] : '';
        const relativeDir = typeof item['relativeDir'] === 'string' ? item['relativeDir'] : '';
        const contentHash = typeof item['contentHash'] === 'string' ? item['contentHash'] : '';
        const promotedAt = typeof item['promotedAt'] === 'string' ? item['promotedAt'] : '';
        if (!skillName || !sourceId || !relativeDir || !contentHash || !promotedAt) continue;
        entries.push({ skillName, sourceId, relativeDir, contentHash, promotedAt });
      }
    }
    return { ledger: { version: PROMOTIONS_VERSION, entries } };
  } catch (error) {
    return {
      ledger: emptyLedger(),
      error: `promotions 读取失败：${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

export async function savePromotions(
  fs: FileSystem,
  path: string,
  ledger: PromotionLedger,
): Promise<void> {
  if (ledger.version !== PROMOTIONS_VERSION) {
    throw new Error(`拒绝写入不支持的 promotions 版本：${ledger.version}`);
  }
  await fs.mkdirp(dirName(path));
  await fs.writeTextFileAtomic(path, `${JSON.stringify(ledger, null, 2)}\n`);
}

/** 从仓库 URL 推断目标 clone 目录名。 */
export function targetRepoName(url: string): string {
  return sourceIdFor(url).replace(/-[0-9a-f]{8}$/, '');
}

/** 目标仓库本地 clone 的默认路径。 */
export function defaultTargetRepoPath(home: string, url: string): string {
  return joinPath(home, '.manage-skills', 'target', targetRepoName(url));
}

/** 确保目标仓库本地 clone 存在；返回根目录与是否本次克隆。 */
export async function ensureTargetRepo(
  fs: FileSystemReader,
  git: GitRunner,
  target: TargetRepoConfig,
  home: string,
): Promise<{ root: string; cloned: boolean }> {
  const root = target.localPath ?? defaultTargetRepoPath(home, target.url);
  const stat = await fs.stat(root);
  if (stat?.isDirectory) return { root, cloned: false };
  await git.clone(target.url, root);
  return { root, cloned: true };
}

/** 目标仓库内某个技能目录的绝对路径。 */
export function promotionTargetPath(targetRoot: string, relativeDir: string): string {
  return joinPath(targetRoot, ...relativeDir.split('/'));
}

function ensuredPromotionTargetPath(targetRoot: string, relativeDir: string): string {
  const absolute = normalizePath(promotionTargetPath(targetRoot, relativeDir));
  const keptRoot = normalizePath(joinPath(targetRoot, 'kept'));
  if (!isUnderPath(absolute, keptRoot) || isSamePath(absolute, keptRoot)) {
    throw new Error(`提升目标不在目标仓库 kept 目录内：${relativeDir}`);
  }
  return absolute;
}

export interface PromotionPathDecision {
  relativeDir: string;
  absoluteDir: string;
  replace: boolean;
  conflict: boolean;
}

function samePathName(a: string, b: string, caseInsensitive: boolean): boolean {
  return caseInsensitive ? a.toLowerCase() === b.toLowerCase() : a === b;
}

/**
 * 决定提升目标的目录：
 * - 台账中同来源同名 → 原地覆盖；
 * - 台账中不同来源同名 → 追加 `--<sourceId>`；
 * - 台账无记录但磁盘已存在 → 按冲突追加后缀。
 */
export async function resolvePromotionPath(
  fs: FileSystemReader,
  targetRoot: string,
  ledger: PromotionLedger,
  skillName: string,
  sourceId: string,
  options: { caseInsensitive?: boolean } = {},
): Promise<PromotionPathDecision> {
  const caseInsensitive = options.caseInsensitive ?? false;
  assertSafeSkillName(skillName);
  if (!isSafeSkillName(sourceId)) {
    throw new Error(`非法来源标识：${JSON.stringify(sourceId)}`);
  }
  const baseRel = `kept/${skillName}`;
  const existing = ledger.entries.find((entry) =>
    samePathName(entry.relativeDir, baseRel, caseInsensitive),
  );
  if (existing) {
    if (existing.sourceId === sourceId) {
      return {
        relativeDir: existing.relativeDir,
        absoluteDir: ensuredPromotionTargetPath(targetRoot, existing.relativeDir),
        replace: true,
        conflict: false,
      };
    }
    return suffixDecision(targetRoot, skillName, sourceId, ledger, caseInsensitive);
  }

  const diskStat = await fs.stat(ensuredPromotionTargetPath(targetRoot, baseRel));
  if (diskStat) return suffixDecision(targetRoot, skillName, sourceId, ledger, caseInsensitive);
  return {
    relativeDir: baseRel,
    absoluteDir: ensuredPromotionTargetPath(targetRoot, baseRel),
    replace: false,
    conflict: false,
  };
}

async function suffixDecision(
  targetRoot: string,
  skillName: string,
  sourceId: string,
  ledger: PromotionLedger,
  caseInsensitive: boolean,
): Promise<PromotionPathDecision> {
  const base = `${skillName}--${sourceId}`;
  let candidate = `kept/${base}`;
  let counter = 2;
  while (ledger.entries.some((entry) => samePathName(entry.relativeDir, candidate, caseInsensitive))) {
    candidate = `kept/${base}-${counter}`;
    counter += 1;
  }
  return {
    relativeDir: candidate,
    absoluteDir: ensuredPromotionTargetPath(targetRoot, candidate),
    replace: false,
    conflict: true,
  };
}

/** 主机注入的目录复制能力：负责递归复制与原子替换。 */
export interface PromotionHost {
  copySkillDir(fromDir: string, toDir: string, options: { replace: boolean }): Promise<void>;
}

export interface PromoteOptions {
  record: SkillRecord;
  targetRoot: string;
  ledgerPath: string;
  fs: FileSystem;
  host: PromotionHost;
  now?: Date;
  caseInsensitive?: boolean;
}

export interface PromotionResult {
  skillName: string;
  sourceId: string;
  relativeDir: string;
  absoluteDir: string;
  replaced: boolean;
  conflict: boolean;
}

/** 提升一个技能到目标仓库本地 clone；只写 `kept/`，不 commit / push。 */
export async function promoteSkill(options: PromoteOptions): Promise<PromotionResult> {
  const { record, targetRoot, ledgerPath, fs, host } = options;
  if (record.unreviewed) throw new Error(`技能未审，不能提升：${record.frontmatter.name ?? record.path}`);
  if (record.stale) throw new Error(`技能已失效，不能提升：${record.frontmatter.name ?? record.path}`);
  if (record.linkBroken) throw new Error(`符号链接失效，不能提升：${record.path}`);

  const skillName = record.frontmatter.name ?? baseName(dirName(record.path));
  const sourceId = record.sourceId ?? 'local';
  const loaded = await loadPromotions(fs, ledgerPath);
  if (loaded.error) throw new Error(`${loaded.error}；已取消写入以保护原文件`);

  const decision = await resolvePromotionPath(fs, targetRoot, loaded.ledger, skillName, sourceId, {
    caseInsensitive: options.caseInsensitive,
  });
  await host.copySkillDir(dirName(record.path), decision.absoluteDir, {
    replace: decision.replace,
  });

  const promotedAt = (options.now ?? new Date()).toISOString();
  const entries = loaded.ledger.entries
    .filter((entry) => normalizePath(entry.relativeDir) !== normalizePath(decision.relativeDir))
    .map((entry) => ({ ...entry }));
  entries.push({
    skillName,
    sourceId,
    relativeDir: decision.relativeDir,
    contentHash: record.hash,
    promotedAt,
  });
  await savePromotions(fs, ledgerPath, { version: PROMOTIONS_VERSION, entries });

  return {
    skillName,
    sourceId,
    relativeDir: decision.relativeDir,
    absoluteDir: decision.absoluteDir,
    replaced: decision.replace,
    conflict: decision.conflict,
  };
}