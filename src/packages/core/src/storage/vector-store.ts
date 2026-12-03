import { dirName } from '../utils/path.js';
import type { FileSystem, FileSystemReader } from '../utils/fs.js';

export const VECTOR_SCHEMA_VERSION = 1;

/** 一条技能向量记录。 */
export interface VectorEntry {
  /** 技能路径（与 index.json 的 SkillRecord.path 一致） */
  id: string;
  /** 生成向量时的技能内容 hash */
  hash: string;
  model: string;
  dim: number;
  vector: number[];
  updatedAt: string;
}

export interface LoadVectorIndexResult {
  entries: Map<string, VectorEntry>;
  /** 文件存在但存在无法解析的行 */
  warnings: string[];
}

/** 按提供方/模型/维度生成索引文件名，避免不同向量空间混用。 */
export function vectorIndexFileName(provider: string, model: string, dim: number): string {
  const safe = `${provider}-${model}-${dim}`.replace(/[^A-Za-z0-9._-]+/g, '-');
  return `${safe}.jsonl`;
}

function isVector(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((item) => typeof item === 'number' && Number.isFinite(item))
  );
}

/** 读取 NDJSON 向量索引；同 id 以后出现的记录为准。 */
export async function loadVectorIndex(
  fs: FileSystemReader,
  path: string,
): Promise<LoadVectorIndexResult> {
  const entries = new Map<string, VectorEntry>();
  const warnings: string[] = [];
  const stat = await fs.stat(path);
  if (!stat?.isFile) return { entries, warnings };
  let text: string;
  try {
    text = await fs.readTextFile(path);
  } catch (error) {
    return {
      entries,
      warnings: [`向量索引读取失败：${error instanceof Error ? error.message : String(error)}`],
    };
  }
  const lines = text.split(/\r?\n/);
  lines.forEach((line, index) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const data = JSON.parse(trimmed) as Partial<VectorEntry>;
      if (
        typeof data.id === 'string' &&
        typeof data.hash === 'string' &&
        typeof data.model === 'string' &&
        typeof data.dim === 'number' &&
        isVector(data.vector)
      ) {
        entries.set(data.id, {
          id: data.id,
          hash: data.hash,
          model: data.model,
          dim: data.dim,
          vector: data.vector,
          updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : '',
        });
      } else {
        warnings.push(`第 ${index + 1} 行向量记录不完整，已跳过`);
      }
    } catch {
      warnings.push(`第 ${index + 1} 行不是合法 JSON，已跳过`);
    }
  });
  return { entries, warnings };
}

/** 原子重写整个向量索引（同时完成压缩）。 */
export async function saveVectorIndex(
  fs: FileSystem,
  path: string,
  entries: Iterable<VectorEntry>,
): Promise<void> {
  await fs.mkdirp(dirName(path));
  const lines = [...entries].map((entry) => JSON.stringify(entry));
  await fs.writeTextFileAtomic(path, lines.length ? `${lines.join('\n')}\n` : '');
}

/** 合并写入向量记录；同 id 覆盖旧记录。 */
export async function upsertVectorEntries(
  fs: FileSystem,
  path: string,
  updates: Iterable<VectorEntry>,
): Promise<Map<string, VectorEntry>> {
  const loaded = await loadVectorIndex(fs, path);
  const entries = loaded.entries;
  for (const entry of updates) entries.set(entry.id, entry);
  await saveVectorIndex(fs, path, entries.values());
  return entries;
}