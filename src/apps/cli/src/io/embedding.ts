import {
  createConfiguredProvider,
  createLocalProvider,
  type EmbeddingProvider,
  type NormalizedEmbeddingConfig,
} from '@manage-skills/core';
import { createLocalEncoder } from './local-embedding.js';

export interface CliEmbedding {
  provider: EmbeddingProvider;
  providerKind: 'local' | 'remote';
  sendBody: boolean;
}

/** CLI 侧嵌入提供方：本机走本地 ONNX，远程从环境变量取密钥。 */
export async function createCliEmbeddingProvider(
  config: NormalizedEmbeddingConfig,
): Promise<CliEmbedding> {
  if (config.provider === 'local') {
    const encoder = await createLocalEncoder(config.local.model, config.local.modelDir);
    return {
      provider: createLocalProvider(encoder),
      providerKind: 'local',
      sendBody: true,
    };
  }
  const apiKey = process.env['MANAGE_SKILLS_EMBEDDING_API_KEY'];
  const provider = await createConfiguredProvider(config, { apiKey });
  return {
    provider,
    providerKind: 'remote',
    sendBody: config.remote.sendBody,
  };
}