import type { NormalizedEmbeddingConfig } from '../../storage/config-store.js';
import { OpenAIEmbeddingProvider } from './remote.js';

/** 向量提供方接口。 */
export interface EmbeddingProvider {
  /** 用于索引文件命名与缓存失效 */
  modelId: string;
  /** 已知维度；未知时由首次返回推断 */
  dimension?: number;
  embed(texts: string[]): Promise<number[][]>;
}

/** 本机编码器：由宿主注入（Node ONNX / Tauri 命令 / 测试桩）。 */
export interface LocalEncoder {
  modelId: string;
  dimension?: number;
  embed(texts: string[]): Promise<number[][]>;
}

export class EmbeddingUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EmbeddingUnavailableError';
  }
}

export function createLocalProvider(encoder: LocalEncoder): EmbeddingProvider {
  return {
    modelId: encoder.modelId,
    dimension: encoder.dimension,
    async embed(texts) {
      const vectors = await encoder.embed(texts);
      if (vectors.length !== texts.length) {
        throw new EmbeddingUnavailableError(
          `本地编码器返回数量不一致：期望 ${texts.length}，实际 ${vectors.length}`,
        );
      }
      return vectors;
    },
  };
}

export interface ProviderDeps {
  /** 本机编码器；未提供时本机提供方不可用 */
  localEncoder?: LocalEncoder;
  /** 远程 API Key；未提供时尝试环境变量由宿主负责 */
  apiKey?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

/** 按配置创建提供方；远程未启用或配置缺失时抛错，由调用方降级为词法。 */
export async function createConfiguredProvider(
  config: NormalizedEmbeddingConfig,
  deps: ProviderDeps = {},
): Promise<EmbeddingProvider> {
  if (config.provider === 'remote') {
    if (!config.remote.enabled) {
      throw new EmbeddingUnavailableError('远程嵌入未启用');
    }
    if (!config.remote.baseUrl) {
      throw new EmbeddingUnavailableError('远程嵌入缺少 baseUrl');
    }
    return new OpenAIEmbeddingProvider({
      baseUrl: config.remote.baseUrl,
      model: config.remote.model,
      apiKey: deps.apiKey,
      headers: config.remote.headers,
      batchSize: config.remote.batchSize,
      timeoutMs: deps.timeoutMs,
      fetchImpl: deps.fetchImpl,
    });
  }
  if (!deps.localEncoder) {
    throw new EmbeddingUnavailableError('本地嵌入模型不可用：未提供编码器或模型文件');
  }
  return createLocalProvider(deps.localEncoder);
}

/** 用固定探针文本探测维度。 */
export async function probeEmbeddingDimension(provider: EmbeddingProvider): Promise<number> {
  if (provider.dimension) return provider.dimension;
  const [vector] = await provider.embed(['dimension probe']);
  if (!vector || vector.length === 0) {
    throw new EmbeddingUnavailableError('嵌入提供方返回空向量');
  }
  return vector.length;
}