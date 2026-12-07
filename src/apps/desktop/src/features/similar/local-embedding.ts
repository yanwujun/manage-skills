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
      env.allowLocalModels = true;
      env.allowRemoteModels = false;
      env.localModelPath = '/models/';
      // 不要覆盖 env.backends.onnx.wasm.wasmPaths：手写路径会让 ORT 用 blob 模块加载工厂，
      // 工厂无法解析同级 wasm，Tauri 回落到 index.html 后被当作 wasm 编译。
      // 新版 transformers 已把 asyncify 构建打进包内并用哈希 URL 引用，直接使用即可。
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