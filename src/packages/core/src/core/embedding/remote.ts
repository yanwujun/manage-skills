import type { EmbeddingProvider } from './provider.js';
import { EmbeddingUnavailableError } from './provider.js';

export interface OpenAIEmbeddingOptions {
  baseUrl: string;
  model: string;
  apiKey?: string;
  headers?: Record<string, string>;
  batchSize?: number;
  timeoutMs?: number;
  retries?: number;
  fetchImpl?: typeof fetch;
}

interface EmbeddingResponse {
  data?: Array<{ embedding?: number[]; index?: number }>;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function endpointOf(baseUrl: string): string {
  const trimmed = baseUrl.replace(/\/+$/, '');
  return trimmed.endsWith('/embeddings') ? trimmed : `${trimmed}/embeddings`;
}

/**
 * OpenAI 兼容 `/v1/embeddings` 提供方。
 * 请求体只含 model / input / encoding_format，不携带路径或设备信息。
 */
export class OpenAIEmbeddingProvider implements EmbeddingProvider {
  readonly modelId: string;
  dimension?: number;
  private readonly url: string;
  private readonly apiKey?: string;
  private readonly headers: Record<string, string>;
  private readonly batchSize: number;
  private readonly timeoutMs: number;
  private readonly retries: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: OpenAIEmbeddingOptions) {
    this.modelId = options.model;
    this.url = endpointOf(options.baseUrl);
    this.apiKey = options.apiKey;
    this.headers = options.headers ?? {};
    this.batchSize = Math.max(1, options.batchSize ?? 16);
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.retries = Math.max(0, options.retries ?? 2);
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async embed(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    const result: number[][] = [];
    for (let start = 0; start < texts.length; start += this.batchSize) {
      const batch = texts.slice(start, start + this.batchSize);
      result.push(...(await this.requestBatch(batch)));
    }
    if (this.dimension === undefined && result[0]) this.dimension = result[0].length;
    return result;
  }

  private async requestBatch(batch: string[]): Promise<number[][]> {
    let lastError: Error | null = null;
    for (let attempt = 0; attempt <= this.retries; attempt += 1) {
      try {
        return await this.requestOnce(batch);
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        const retryable =
          error instanceof EmbeddingUnavailableError ? error.message.includes('HTTP 429') || /HTTP 5\d\d/.test(error.message) : false;
        if (!retryable || attempt === this.retries) break;
        await sleep(500 * 2 ** attempt);
      }
    }
    throw lastError ?? new EmbeddingUnavailableError('远程嵌入请求失败');
  }

  private async requestOnce(batch: string[]): Promise<number[][]> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...this.headers,
      };
      if (this.apiKey) headers['Authorization'] = `Bearer ${this.apiKey}`;
      const response = await this.fetchImpl(this.url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: this.modelId,
          input: batch,
          encoding_format: 'float',
        }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        throw new EmbeddingUnavailableError(
          `远程嵌入返回 HTTP ${response.status}${detail ? `：${detail.slice(0, 200)}` : ''}`,
        );
      }
      const json = (await response.json()) as EmbeddingResponse;
      const data = Array.isArray(json.data) ? json.data : [];
      if (data.length !== batch.length) {
        throw new EmbeddingUnavailableError(
          `远程嵌入返回数量不一致：期望 ${batch.length}，实际 ${data.length}`,
        );
      }
      const ordered = [...data].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
      const vectors = ordered.map((item) => item.embedding ?? []);
      for (const vector of vectors) {
        if (!vector.length || vector.some((value) => typeof value !== 'number' || !Number.isFinite(value))) {
          throw new EmbeddingUnavailableError('远程嵌入返回了非法向量');
        }
      }
      const dim = vectors[0]!.length;
      if (vectors.some((vector) => vector.length !== dim)) {
        throw new EmbeddingUnavailableError('远程嵌入返回的向量维度不一致');
      }
      return vectors;
    } catch (error) {
      if (error instanceof EmbeddingUnavailableError) throw error;
      if (error instanceof Error && error.name === 'AbortError') {
        throw new EmbeddingUnavailableError('远程嵌入请求超时');
      }
      throw new EmbeddingUnavailableError(
        `远程嵌入请求失败：${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      clearTimeout(timer);
    }
  }
}