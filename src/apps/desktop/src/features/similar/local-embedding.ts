import { EmbeddingUnavailableError, type LocalEncoder } from '@manage-skills/core';

interface Extractor {
  (texts: string[], options: { pooling: 'mean'; normalize: boolean }): Promise<{
    dims: number[];
    data: Float32Array | number[];
  }>;
}

let cached: Promise<Extractor> | null = null;
let cachedModel = '';

/** 桌面端本机编码器：模型与 WASM 随应用资源分发，运行时不访问网络。 */
export async function createDesktopLocalEncoder(modelId: string): Promise<LocalEncoder> {
  if (!cached || cachedModel !== modelId) {
    cachedModel = modelId;
    cached = (async () => {
      const { pipeline, env } = await import('@huggingface/transformers');
      env.allowRemoteModels = false;
      env.localModelPath = '/models/';
      if (env.backends.onnx.wasm) env.backends.onnx.wasm.wasmPaths = '/wasm/';
      try {
        return (await pipeline('feature-extraction', modelId, {
          dtype: 'int8',
        })) as unknown as Extractor;
      } catch (error) {
        throw new EmbeddingUnavailableError(
          `本机模型加载失败（${modelId}）：${error instanceof Error ? error.message : String(error)}`,
        );
      }
    })();
  }
  const extractor = await cached;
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