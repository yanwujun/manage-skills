import { dirName, joinPath } from '../../utils/path.js';
import type { FileSystem, FileSystemReader } from '../../utils/fs.js';
import type { SkillRecord } from '../../types/index.js';
import {
  loadVectorIndex,
  saveVectorIndex,
  vectorIndexFileName,
  type VectorEntry,
} from '../../storage/vector-store.js';
import { buildEmbeddingTextFromContent } from './text.js';
import { probeEmbeddingDimension, type EmbeddingProvider } from './provider.js';

export interface EnsureVectorsOptions {
  fs: FileSystemReader;
  records: SkillRecord[];
  provider: EmbeddingProvider;
  providerKind: 'local' | 'remote';
  /** 向量目录；缺省时只在内存中计算，不读写索引 */
  storeDir?: string;
  sendBody?: boolean;
  batchSize?: number;
  maxTokens?: number;
  now?: Date;
}

export interface EnsureVectorsResult {
  vectors: Map<string, number[]>;
  embedded: number;
  reused: number;
  dimension: number;
  indexPath: string;
  warnings: string[];
}

/**
 * 按内容 hash 增量计算向量：
 * - hash 未变且模型/维度一致 → 复用；
 * - 维度由探针确定，索引文件按 provider/model/dim 隔离；
 * - 返回技能路径 → 向量。
 */
export async function ensureVectors(options: EnsureVectorsOptions): Promise<EnsureVectorsResult> {
  const { fs, records, provider, providerKind, storeDir } = options;
  const dimension = await probeEmbeddingDimension(provider);
  const indexPath = storeDir
    ? joinPath(storeDir, vectorIndexFileName(providerKind, provider.modelId, dimension))
    : '';
  const loaded = indexPath
    ? await loadVectorIndex(fs, indexPath)
    : { entries: new Map<string, VectorEntry>(), warnings: [] as string[] };
  const warnings = [...loaded.warnings];
  const entries = new Map<string, VectorEntry>();
  for (const [id, entry] of loaded.entries) {
    if (entry.model === provider.modelId && entry.dim === dimension) entries.set(id, entry);
  }

  const vectors = new Map<string, number[]>();
  const pending: Array<{ record: SkillRecord; text: string }> = [];
  let reused = 0;

  for (const record of records) {
    if (record.stale) continue;
    const existing = entries.get(record.path);
    if (existing && existing.hash === record.hash) {
      vectors.set(record.path, existing.vector);
      reused += 1;
      continue;
    }
    let content: string;
    try {
      content = await fs.readTextFile(record.path);
    } catch {
      warnings.push(`读取失败，跳过向量：${record.path}`);
      continue;
    }
    const text = buildEmbeddingTextFromContent(record, content, {
      sendBody: options.sendBody,
      maxTokens: options.maxTokens,
    });
    if (!text) {
      warnings.push(`文本为空，跳过向量：${record.path}`);
      continue;
    }
    pending.push({ record, text });
  }

  const batchSize = Math.max(1, options.batchSize ?? 16);
  const now = (options.now ?? new Date()).toISOString();
  let embedded = 0;
  for (let start = 0; start < pending.length; start += batchSize) {
    const batch = pending.slice(start, start + batchSize);
    const result = await provider.embed(batch.map((item) => item.text));
    if (result.length !== batch.length) {
      throw new Error(`嵌入返回数量不一致：期望 ${batch.length}，实际 ${result.length}`);
    }
    for (let index = 0; index < batch.length; index += 1) {
      const item = batch[index]!;
      const vector = result[index]!;
      if (vector.length !== dimension) {
        throw new Error(
          `嵌入维度不一致：期望 ${dimension}，实际 ${vector.length}（模型 ${provider.modelId}）`,
        );
      }
      const entry: VectorEntry = {
        id: item.record.path,
        hash: item.record.hash,
        model: provider.modelId,
        dim: dimension,
        vector,
        updatedAt: now,
      };
      entries.set(entry.id, entry);
      vectors.set(entry.id, vector);
      embedded += 1;
    }
  }

  if (embedded > 0 && indexPath) {
    const writable = fs as Partial<FileSystem>;
    if (typeof writable.mkdirp === 'function' && typeof writable.writeTextFileAtomic === 'function') {
      const writableFs = fs as FileSystem;
      await writableFs.mkdirp(dirName(indexPath));
      await saveVectorIndex(writableFs, indexPath, entries.values());
    } else {
      warnings.push('文件系统不可写，向量仅在本次内存中生效');
    }
  }

  return { vectors, embedded, reused, dimension, indexPath, warnings };
}