import { parseSkillFile } from './frontmatter.js';
import { baseName, dirName, joinPath, normalizePath } from '../utils/path.js';
import { sha256Hex } from '../utils/sha256.js';
import { utf8Decode } from '../utils/encoding.js';
import { listBlobHashes, removeBlob, writeBlob } from '../storage/blob-store.js';
import { appendHistory, loadHistory, saveHistory } from '../storage/history-store.js';
import type { FileSystem, FileSystemReader } from '../utils/fs.js';
import type {
  AgentId,
  HistoryCause,
  HistoryEntry,
  SkillRecord,
  VersionBumpKind,
} from '../types/index.js';

/** 条目对应的技能名：优先 frontmatter name，回退到目录名。 */
export function historyName(entry: HistoryEntry): string {
  return entry.name ?? baseName(dirName(entry.path));
}

/** 每个路径的最后一条历史（按文件顺序，后者覆盖前者）。 */
export function latestByPath(entries: HistoryEntry[]): Map<string, HistoryEntry> {
  const map = new Map<string, HistoryEntry>();
  for (const entry of entries) map.set(entry.path, entry);
  return map;
}

export interface VersionDrift {
  path: string;
  name: string;
  /** 该路径最新一条历史（代表当前内容） */
  latest: HistoryEntry;
  /** 当前 version 段的第一条历史（基线） */
  baseline: HistoryEntry;
  /** 该路径历史中是否声明过 version */
  everVersioned: boolean;
}

/**
 * 检出版本漂移：同一路径在「当前 version 段」内内容发生过变化。
 * 基线取该 version 首次出现的条目——扫描会把本次变化立即写入历史，
 * 因此不能用「当前记录 vs 最近一条历史」判定，否则永远判不出漂移。
 */
export function findVersionDrifts(entries: HistoryEntry[]): VersionDrift[] {
  const byPath = new Map<string, HistoryEntry[]>();
  for (const entry of entries) {
    const list = byPath.get(entry.path);
    if (list) {
      list.push(entry);
    } else {
      byPath.set(entry.path, [entry]);
    }
  }

  const drifts: VersionDrift[] = [];
  for (const [path, list] of byPath) {
    const latest = list[list.length - 1]!;
    const version = latest.version ?? '';
    let index = list.length - 1;
    while (index > 0 && (list[index - 1]!.version ?? '') === version) index -= 1;
    const baseline = list[index]!;
    if (baseline.hash === latest.hash) continue;
    drifts.push({
      path,
      name: historyName(latest),
      latest,
      baseline,
      everVersioned: list.some((entry) => Boolean(entry.version)),
    });
  }

  return drifts.sort((a, b) => a.path.localeCompare(b.path));
}

export interface DetectHistoryOptions {
  cause?: HistoryCause;
  note?: string;
  now?: Date;
}

/** 对比本次扫描结果与历史，生成需要追加的条目（不改源文件）。 */
export function detectHistoryChanges(
  records: SkillRecord[],
  previous: HistoryEntry[],
  options: DetectHistoryOptions = {},
): HistoryEntry[] {
  const latest = latestByPath(previous);
  const now = options.now ?? new Date();
  const cause = options.cause ?? 'scan';
  const entries: HistoryEntry[] = [];

  for (const record of records) {
    if (!record.hash) continue;
    const last = latest.get(record.path);
    if (last && last.hash === record.hash) continue;
    entries.push({
      path: record.path,
      instanceId: record.instanceId,
      agent: record.agent,
      name: record.frontmatter.name ?? baseName(dirName(record.path)),
      hash: record.hash,
      size: record.size,
      mtimeMs: record.mtimeMs,
      ...(record.frontmatter.version ? { version: record.frontmatter.version } : {}),
      cause,
      ...(options.note ? { note: options.note } : {}),
      recordedAt: now.toISOString(),
    });
  }

  return entries.sort((a, b) => a.path.localeCompare(b.path));
}

export interface HistoryEntryContext {
  agent: AgentId;
  instanceId?: string;
  cause: HistoryCause;
  note?: string;
  now?: Date;
}

/** 从磁盘上的技能文件构建一条历史条目；读取或解析失败返回 null。 */
export async function buildHistoryEntryFromFile(
  fs: FileSystemReader,
  path: string,
  context: HistoryEntryContext,
): Promise<HistoryEntry | null> {
  try {
    const bytes = await fs.readFile(path);
    const stat = await fs.stat(path);
    const parsed = parseSkillFile(utf8Decode(bytes));
    return {
      path,
      ...(context.instanceId ? { instanceId: context.instanceId } : {}),
      agent: context.agent,
      name: parsed.frontmatter.name ?? baseName(dirName(path)),
      hash: sha256Hex(bytes),
      size: stat?.size ?? bytes.length,
      mtimeMs: stat?.mtimeMs ?? 0,
      ...(parsed.frontmatter.version ? { version: parsed.frontmatter.version } : {}),
      cause: context.cause,
      ...(context.note ? { note: context.note } : {}),
      recordedAt: (context.now ?? new Date()).toISOString(),
    };
  } catch {
    return null;
  }
}

export interface HistoryStoragePaths {
  historyPath: string;
  blobsDir: string;
}

export interface PersistHistoryResult {
  added: HistoryEntry[];
  warnings: string[];
}

/**
 * 持久化历史条目：写入对应快照后追加到历史文件。
 * - 与最近一条同路径同 hash 的条目跳过（防止重复扫描产生重复记录）；
 * - 单个技能读取失败只产生告警，不中断整轮记录；
 * - 只写中央库，不触碰技能源文件。
 */
export async function persistHistoryEntries(
  fs: FileSystemReader & FileSystem,
  paths: HistoryStoragePaths,
  entries: HistoryEntry[],
  previous: HistoryEntry[] = [],
): Promise<PersistHistoryResult> {
  const latest = latestByPath(previous);
  const added: HistoryEntry[] = [];
  const warnings: string[] = [];

  for (const entry of entries) {
    if (latest.get(entry.path)?.hash === entry.hash) continue;
    try {
      const content = await fs.readTextFile(entry.path);
      await writeBlob(fs, paths.blobsDir, entry.hash, content);
      added.push(entry);
    } catch (error) {
      warnings.push(
        `快照写入失败（${entry.path}）：${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  await appendHistory(fs, paths.historyPath, added);
  return { added, warnings };
}

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

/** 按增量位计算下一个版本号；缺少版本时给 0.1.0，格式不符时报错。 */
export function planVersionBump(current: string | undefined, kind: VersionBumpKind): string {
  if (!current) return '0.1.0';
  const match = SEMVER.exec(current.trim());
  if (!match) {
    throw new Error(`版本号无法解析：${current}（需为三段式，如 1.2.3）`);
  }
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (kind === 'major') return `${major + 1}.0.0`;
  if (kind === 'minor') return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

/** 按技能名聚合历史（组内按时间倒序），不合并不同路径的演进。 */
export function groupHistoryByName(entries: HistoryEntry[]): Map<string, HistoryEntry[]> {
  const groups = new Map<string, HistoryEntry[]>();
  for (const entry of entries) {
    const name = historyName(entry);
    const list = groups.get(name);
    if (list) {
      list.push(entry);
    } else {
      groups.set(name, [entry]);
    }
  }
  for (const list of groups.values()) {
    list.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt) || a.path.localeCompare(b.path));
  }
  return groups;
}

export interface HistoryPurgePaths {
  historyPath: string;
  blobsDir: string;
  /** 评测结果目录；存在时其引用的来源/目标快照也计入保留范围 */
  evalResultsDir?: string;
}

export interface HistoryPurgeResult {
  removedEntries: number;
  removedBlobs: string[];
  keptBlobs: number;
  /** 评测目录存在不可读/损坏文件时保守跳过全部 blob 回收 */
  skippedBlobReclaim?: boolean;
  /** 触发保守跳过时的不可读路径（供 CLI 提示） */
  unreadableEvalFiles?: string[];
}

/**
 * 从评测结果 JSON 提取快照 hash：优先真实结构 `from.hash` / `to.hash`，
 * 兼容旧版顶层 `fromHash` / `toHash`，并兜底 `summary.from.hash` / `summary.to.hash`。
 * 非对象返回 null（调用方按不可读保守处理）。
 */
export function extractEvalHashes(parsed: unknown): string[] | null {
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
  const data = parsed as Record<string, unknown>;
  const refs = new Set<string>();
  const add = (value: unknown): void => {
    if (typeof value === 'string' && value) refs.add(value);
  };
  const addSide = (side: unknown): void => {
    if (typeof side !== 'object' || side === null) return;
    add((side as Record<string, unknown>)['hash']);
  };
  addSide(data['from']);
  addSide(data['to']);
  add(data['fromHash']);
  add(data['toHash']);
  const summary = data['summary'];
  if (typeof summary === 'object' && summary !== null) {
    addSide((summary as Record<string, unknown>)['from']);
    addSide((summary as Record<string, unknown>)['to']);
  }
  return [...refs];
}

interface EvalRefCollection {
  refs: Set<string>;
  unreadable: string[];
}

async function collectEvalRefs(
  fs: FileSystemReader,
  dir: string,
  depth = 0,
): Promise<EvalRefCollection> {
  const refs = new Set<string>();
  const unreadable: string[] = [];
  if (depth > 4) {
    unreadable.push(dir);
    return { refs, unreadable };
  }
  let entries;
  try {
    entries = await fs.readDir(dir);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | undefined)?.code;
    if (code !== 'ENOENT' && code !== 'ENOTDIR') unreadable.push(dir);
    return { refs, unreadable };
  }
  for (const entry of entries) {
    const child = joinPath(dir, entry.name);
    if (entry.isDirectory) {
      const nested = await collectEvalRefs(fs, child, depth + 1);
      for (const ref of nested.refs) refs.add(ref);
      unreadable.push(...nested.unreadable);
      continue;
    }
    if (!entry.isFile || !entry.name.endsWith('.json')) continue;
    try {
      const parsed: unknown = JSON.parse(await fs.readTextFile(child));
      const hashes = extractEvalHashes(parsed);
      if (!hashes) {
        unreadable.push(child);
        continue;
      }
      for (const ref of hashes) refs.add(ref);
    } catch {
      unreadable.push(child);
    }
  }
  return { refs, unreadable };
}

/**
 * 清理指定技能（名称或路径）的历史，并回收不再被任何历史或评测结果引用的快照。
 * 评测结果目录出现不可读/损坏文件时保守跳过全部 blob 回收，避免误删仍被引用的快照。
 */
export async function purgeSkillHistory(
  fs: FileSystem,
  paths: HistoryPurgePaths,
  target: string,
): Promise<HistoryPurgeResult> {
  const loaded = await loadHistory(fs, paths.historyPath);
  const normalizedTarget = normalizePath(target);
  const kept = loaded.entries.filter(
    (entry) =>
      historyName(entry) !== target && normalizePath(entry.path) !== normalizedTarget,
  );
  const removedEntries = loaded.entries.length - kept.length;
  if (removedEntries > 0) await saveHistory(fs, paths.historyPath, kept);

  const referenced = new Set(kept.map((entry) => entry.hash));
  let unreadableEvalFiles: string[] = [];
  if (paths.evalResultsDir) {
    const collected = await collectEvalRefs(fs, paths.evalResultsDir);
    for (const ref of collected.refs) referenced.add(ref);
    unreadableEvalFiles = collected.unreadable;
  }

  const blobHashes = await listBlobHashes(fs, paths.blobsDir);
  if (unreadableEvalFiles.length > 0) {
    return {
      removedEntries,
      removedBlobs: [],
      keptBlobs: blobHashes.length,
      skippedBlobReclaim: true,
      unreadableEvalFiles,
    };
  }

  const removedBlobs: string[] = [];
  let keptBlobs = 0;
  for (const hash of blobHashes) {
    if (referenced.has(hash)) {
      keptBlobs += 1;
      continue;
    }
    await removeBlob(fs, paths.blobsDir, hash);
    removedBlobs.push(hash);
  }

  return { removedEntries, removedBlobs, keptBlobs };
}