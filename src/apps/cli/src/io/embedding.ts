import {
  createConfiguredProvider,
  type EmbeddingProvider,
  type NormalizedEmbeddingConfig,
} from '@manage-skills/core';

export interface CliEmbedding {
  provider: EmbeddingProvider;
  providerKind: 'local' | 'remote';
  sendBody: boolean;
}

/** CLI 侧嵌入提供方：远程从环境变量取密钥；本机编码器尚未接入时明确报错。 */
export async function createCliEmbeddingProvider(
  config: NormalizedEmbeddingConfig,
): Promise<CliEmbedding> {
  const apiKey = process.env['MANAGE_SKILLS_EMBEDDING_API_KEY'];
  const provider = await createConfiguredProvider(config, { apiKey });
  return {
    provider,
    providerKind: config.provider,
    sendBody: config.provider === 'local' ? true : config.remote.sendBody,
  };
}