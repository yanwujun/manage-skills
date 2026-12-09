import { dirName, normalizePath } from '../utils/path.js';
import type { FileSystem, FileSystemReader } from '../utils/fs.js';
import type { Finding, FindingKind } from '../report/types.js';

/** 一条抑制记录覆盖的全部 side（路径与内容 hash）。 */
export interface AuditSuppressionSide {
  path: string;
  hash: string;
}

/** `~/.manage-skills/audit-suppressions.json` 中的一条忽略记录。 */
export interface AuditSuppressionEntry {
  /** `kind:path#hash|path#hash`（sides 排序后拼接） */
  key: string;
  kind: FindingKind;
  sides: AuditSuppressionSide[];
  createdAt: string;
}

export interface LoadSuppressionsResult {
  entries: AuditSuppressionEntry[];
  /** 文件存在但无法解析时给出错误；调用方不得覆盖原文件 */
  error?: string;
}

const KINDS: readonly FindingKind[] = [
  'drift',
  'dup',
  'invalid',
  'name-path-conflict',
  'similar',
  'version-drift',
  'unversioned',
];

/** 生成抑制 key：类别 + 全部 side 的 `path#hash`（排序后）。 */
export function suppressionKey(
  kind: FindingKind,
  sides: readonly AuditSuppressionSide[],
): string {
  const parts = sides.map((side) => `${normalizePath(side.path)}#${side.hash}`).sort();
  return `${kind}:${parts.join('|')}`;
}

export function suppressionKeyForFinding(finding: Finding): string {
  return suppressionKey(finding.kind, finding.sides);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseEntry(value: unknown): AuditSuppressionEntry | null {
  if (!isRecord(value)) return null;
  const { key, kind, sides, createdAt } = value;
  if (typeof key !== 'string' || !key) return null;
  if (typeof kind !== 'string' || !KINDS.includes(kind as FindingKind)) return null;
  if (!Array.isArray(sides)) return null;
  const parsedSides: AuditSuppressionSide[] = [];
  for (const side of sides) {
    if (!isRecord(side)) return null;
    const { path, hash } = side;
    if (typeof path !== 'string' || typeof hash !== 'string') return null;
    parsedSides.push({ path, hash });
  }
  if (parsedSides.length === 0) return null;
  return {
    key,
    kind: kind as FindingKind,
    sides: parsedSides,
    createdAt: typeof createdAt === 'string' ? createdAt : '',
  };
}

/** 读取抑制表；文件不存在视为空表，内容损坏时返回空表与错误信息。 */
export async function loadAuditSuppressions(
  fs: FileSystemReader,
  path: string,
): Promise<LoadSuppressionsResult> {
  const stat = await fs.stat(path);
  if (!stat || !stat.isFile) return { entries: [] };
  try {
    const data: unknown = JSON.parse(await fs.readTextFile(path));
    if (!Array.isArray(data)) {
      return { entries: [], error: 'audit-suppressions.json 顶层必须是数组' };
    }
    const entries: AuditSuppressionEntry[] = [];
    for (const item of data) {
      const entry = parseEntry(item);
      if (entry) entries.push(entry);
    }
    return { entries };
  } catch (error) {
    return {
      entries: [],
      error: `audit-suppressions.json 解析失败：${
        error instanceof Error ? error.message : String(error)
      }`,
    };
  }
}

/** 原子写入抑制表；保留传入顺序。 */
export async function saveAuditSuppressions(
  fs: FileSystem,
  path: string,
  entries: readonly AuditSuppressionEntry[],
): Promise<void> {
  await fs.mkdirp(dirName(path));
  await fs.writeTextFileAtomic(path, `${JSON.stringify(entries, null, 2)}\n`);
}

/** 过滤掉已被抑制的审计结果。 */
export function filterSuppressedFindings<T extends Finding>(
  findings: readonly T[],
  entries: readonly AuditSuppressionEntry[],
): T[] {
  if (entries.length === 0) return [...findings];
  const keys = new Set(entries.map((entry) => entry.key));
  return findings.filter((finding) => !keys.has(suppressionKeyForFinding(finding)));
}