import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EmbeddingUnavailableError,
  type LocalEncoder,
} from '@manage-skills/core';

interface Extractor {
  (texts: string[], options: { pooling: 'mean'; normalize: boolean }): Promise<{
    dims: number[];
    data: Float32Array | number[];
  }>;
  dispose?: () => Promise<void>;
}

const cache = new Map<string, Promise<Extractor>>();

function candidateRoots(): string[] {
  const roots: string[] = [];
  const override = process.env['MANAGE_SKILLS_MODEL_DIR'];
  if (override) roots.push(override);
  roots.push(join(homedir(), '.manage-skills', 'models'));
  roots.push(join(process.cwd(), 'models'));
  try {
    // dist/cli.js -> 仓库根/models
    roots.push(fileURLToPath(new URL('../models/', import.meta.url)));
  } catch {
    // ignore
  }
  return [...new Set(roots.map((item) => item.trim()).filter(Boolean))];
}

function resolveModelDir(modelId: string, explicit?: string): string {
  if (explicit) {
    if (!existsSync(explicit)) {
      throw new EmbeddingUnavailableError(`本机模型目录不存在：${explicit}`);
    }
    return explicit;
  }
  for (const root of candidateRoots()) {
    const target = join(root, modelId);
    if (existsSync(join(target, 'config.json'))) return target;
  }
  throw new EmbeddingUnavailableError(
    `未找到本机模型 ${modelId}；请放到 ~/.manage-skills/models/${modelId} 或设置 MANAGE_SKILLS_MODEL_DIR`,
  );
}

async function loadExtractor(modelDir: string): Promise<Extractor> {
  const cached = cache.get(modelDir);
  if (cached) return cached;
  const promise = (async () => {
    const { pipeline, env } = await import('@huggingface/transformers');
    env.allowRemoteModels = false;
    env.localModelPath = dirname(modelDir);
    const extractor = (await pipeline('feature-extraction', modelDir.split(/[\\/]/).pop()!, {
      dtype: 'int8',
    })) as unknown as Extractor;
    return extractor;
  })();
  cache.set(modelDir, promise);
  return promise;
}

/** CLI 本机编码器：Transformers.js + 本地 int8 ONNX，不发起网络请求。 */
export async function createLocalEncoder(
  modelId: string,
  modelDir?: string,
): Promise<LocalEncoder> {
  const resolved = resolveModelDir(modelId, modelDir);
  const extractor = await loadExtractor(resolved);
  return {
    modelId,
    async embed(texts) {
      if (texts.length === 0) return [];
      const output = await extractor(texts, { pooling: 'mean', normalize: true });
      const count = output.dims[0] ?? 0;
      const dim = output.dims[1] ?? 0;
      const data = output.data;
      const vectors: number[][] = [];
      for (let i = 0; i < count; i += 1) {
        const row: number[] = [];
        for (let j = 0; j < dim; j += 1) row.push(Number(data[i * dim + j]));
        vectors.push(row);
      }
      return vectors;
    },
  };
}