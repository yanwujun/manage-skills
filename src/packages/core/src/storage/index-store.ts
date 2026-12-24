import { dirName } from '../utils/path.js';
import type { FileSystem, FileSystemReader } from '../utils/fs.js';
import type { ManageSkillsIndex, SkillRecord } from '../types/index.js';

export const INDEX_FILE_NAME = 'index.json';

export const INDEX_SCHEMA_VERSION = 2;

/** 可读的历史版本；读取时按最新结构补齐字段。 */
const SUPPORTED_VERSIONS = new Set([1, INDEX_SCHEMA_VERSION]);

export interface LoadIndexResult {
  index: ManageSkillsIndex | null;
  error?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 读取索引；版本不认识时返回错误且不提供 index（调用方不得覆盖）。 */
export async function loadIndex(fs: FileSystemReader, path: string): Promise<LoadIndexResult> {
  const stat = await fs.stat(path);
  if (!stat || !stat.isFile) return { index: null };

  try {
    const raw = await fs.readTextFile(path);
    const data: unknown = JSON.parse(raw);
    if (!isRecord(data)) return { index: null, error: '索引格式不正确' };
    if (!SUPPORTED_VERSIONS.has(data['schemaVersion'] as number)) {
      return { index: null, error: `不支持的索引版本：${String(data['schemaVersion'])}` };
    }
    if (!Array.isArray(data['skills'])) return { index: null, error: '索引缺少 skills 数组' };
    const skills = (data['skills'] as SkillRecord[]).map((skill) => ({
      ...skill,
      tagState: skill.tagState ?? { added: [], removed: [] },
    }));
    return {
      index: {
        schemaVersion: INDEX_SCHEMA_VERSION,
        generatedAt: typeof data['generatedAt'] === 'string' ? data['generatedAt'] : '',
        skills,
      },
    };
  } catch (error) {
    return { index: null, error: `索引读取失败：${error instanceof Error ? error.message : String(error)}` };
  }
}

/** 原子写入索引（临时文件 + rename 由 FileSystem 实现保证）。 */
export async function saveIndex(
  fs: FileSystem,
  path: string,
  index: ManageSkillsIndex,
): Promise<void> {
  if (index.schemaVersion !== INDEX_SCHEMA_VERSION) {
    throw new Error(`拒绝写入不支持的索引版本：${index.schemaVersion}`);
  }
  await fs.mkdirp(dirName(path));
  await fs.writeTextFileAtomic(path, `${JSON.stringify(index, null, 2)}\n`);
}

/**
 * 扫描刷新的唯一入口：先读取既有索引 → mergeScan → 原子写回。
 * - 旧索引保留 tagState / category 等手工字段，stale 记录不丢弃；
 * - 旧索引无法解析或版本不认识时抛错，且不写入，避免覆盖用户数据。
 */
export async function refreshIndex(
  fs: FileSystem,
  path: string,
  records: SkillRecord[],
  now: Date = new Date(),
): Promise<ManageSkillsIndex> {
  const loaded = await loadIndex(fs, path);
  if (loaded.error) {
    throw new Error(`${loaded.error}；已取消写入以保护原索引`);
  }
  const index = mergeScan(loaded.index, records, now);
  await saveIndex(fs, path, index);
  return index;
}

export interface PruneStaleResult {
  index: ManageSkillsIndex;
  /** 本次移除的 stale 记录数 */
  removed: number;
}

/**
 * 显式清理索引中的 stale 记录；索引损坏或版本不认识时抛错且不写盘。
 * 没有 stale 记录时不重写索引，保留原 generatedAt。
 */
export async function pruneStaleRecords(
  fs: FileSystem,
  path: string,
  now: Date = new Date(),
): Promise<PruneStaleResult> {
  const loaded = await loadIndex(fs, path);
  if (loaded.error) throw new Error(`${loaded.error}；已取消写入以保护原索引`);
  if (!loaded.index) {
    return {
      index: {
        schemaVersion: INDEX_SCHEMA_VERSION,
        generatedAt: now.toISOString(),
        skills: [],
      },
      removed: 0,
    };
  }
  const skills = loaded.index.skills.filter((record) => !record.stale);
  const removed = loaded.index.skills.length - skills.length;
  if (removed === 0) return { index: loaded.index, removed: 0 };
  const index: ManageSkillsIndex = {
    ...loaded.index,
    generatedAt: now.toISOString(),
    skills,
  };
  await saveIndex(fs, path, index);
  return { index, removed };
}

/**
 * 局部合并索引记录：只覆盖同路径条目，不把未出现的旧记录标 stale。
 * 用于源仓库确认、拉取与提升后刷新，避免影响本机 Agent 的扫描结果。
 */
export async function upsertIndexRecords(
  fs: FileSystem,
  path: string,
  records: SkillRecord[],
  now: Date = new Date(),
): Promise<ManageSkillsIndex> {
  const loaded = await loadIndex(fs, path);
  if (loaded.error) throw new Error(`${loaded.error}；已取消写入以保护原索引`);
  const byPath = new Map<string, SkillRecord>();
  for (const item of loaded.index?.skills ?? []) byPath.set(item.path, item);
  for (const record of records) {
    const old = byPath.get(record.path);
    byPath.set(record.path, old ? { ...old, ...record, stale: false } : record);
  }
  const index: ManageSkillsIndex = {
    schemaVersion: INDEX_SCHEMA_VERSION,
    generatedAt: now.toISOString(),
    skills: [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path)),
  };
  await saveIndex(fs, path, index);
  return index;
}

/** 用某个源的最新记录替换索引中的同源条目，保留其它来源与本机技能。 */
export async function replaceSourceRecords(
  fs: FileSystem,
  path: string,
  sourceId: string,
  records: SkillRecord[],
  now: Date = new Date(),
): Promise<ManageSkillsIndex> {
  const loaded = await loadIndex(fs, path);
  if (loaded.error) throw new Error(`${loaded.error}；已取消写入以保护原索引`);
  const previousByPath = new Map(
    (loaded.index?.skills ?? [])
      .filter((item) => item.sourceId === sourceId)
      .map((item) => [item.path, item]),
  );
  const others = (loaded.index?.skills ?? []).filter((item) => item.sourceId !== sourceId);
  const next = records.map((record) => {
    const old = previousByPath.get(record.path);
    return old ? { ...old, ...record, stale: false } : record;
  });
  const index: ManageSkillsIndex = {
    schemaVersion: INDEX_SCHEMA_VERSION,
    generatedAt: now.toISOString(),
    skills: [...others, ...next].sort((a, b) => a.path.localeCompare(b.path)),
  };
  await saveIndex(fs, path, index);
  return index;
}

/** 把某个源仓库的索引条目标记为 stale（移除源时使用）。 */
export async function markSourceRemoved(
  fs: FileSystem,
  path: string,
  sourceId: string,
  now: Date = new Date(),
): Promise<ManageSkillsIndex> {
  const loaded = await loadIndex(fs, path);
  if (loaded.error) throw new Error(`${loaded.error}；已取消写入以保护原索引`);
  const skills = (loaded.index?.skills ?? []).map((item) =>
    item.sourceId === sourceId ? { ...item, stale: true } : item,
  );
  const index: ManageSkillsIndex = {
    schemaVersion: INDEX_SCHEMA_VERSION,
    generatedAt: now.toISOString(),
    skills,
  };
  await saveIndex(fs, path, index);
  return index;
}
export function mergeScan(
  previous: ManageSkillsIndex | null,
  records: SkillRecord[],
  now: Date = new Date(),
): ManageSkillsIndex {
  const previousByPath = new Map<string, SkillRecord>();
  for (const item of previous?.skills ?? []) {
    previousByPath.set(item.path, item);
  }

  const currentPaths = new Set(records.map((record) => record.path));
  const merged: SkillRecord[] = records.map((record) => {
    const old = previousByPath.get(record.path);
    if (!old) return record;
    const next: SkillRecord = { ...old, ...record, stale: false };
    // 扫描态字段以本次结果为准：新记录未携带时清除，避免旧的错误/链接/生成物标记残留。
    const transient = [
      'error',
      'errorKind',
      'link',
      'linkTarget',
      'linkBroken',
      'generated',
    ] as const;
    for (const key of transient) {
      if (!(key in record)) delete next[key];
    }
    return next;
  });

  for (const old of previous?.skills ?? []) {
    if (!currentPaths.has(old.path)) {
      merged.push({ ...old, stale: true });
    }
  }

  merged.sort((a, b) => a.path.localeCompare(b.path));
  return {
    schemaVersion: INDEX_SCHEMA_VERSION,
    generatedAt: now.toISOString(),
    skills: merged,
  };
}