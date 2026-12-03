import {
  ensureVectors,
  getEmbeddingConfig,
  loadConfig,
  loadIndex,
} from '@manage-skills/core';
import { createNodeFs } from '../io/node-fs.js';
import { createPlatformEnv } from '../io/env.js';
import { createCliEmbeddingProvider } from '../io/embedding.js';
import { configPath, indexPath, vectorsDir } from '../io/paths.js';

export interface EmbeddingCommandOptions {
  action?: string;
  json?: boolean;
}

function fail(message: string): number {
  console.error(message);
  return 1;
}

export async function runEmbedding(options: EmbeddingCommandOptions): Promise<number> {
  const action = options.action ?? 'status';
  if (action !== 'status' && action !== 'rebuild') {
    return fail(`未知子命令：${action}（支持 status/rebuild）`);
  }

  const env = createPlatformEnv();
  const fs = createNodeFs();
  const loaded = await loadConfig(fs, configPath(env.homedir));
  if (loaded.error) return fail(loaded.error);
  const config = getEmbeddingConfig(loaded.config);

  if (action === 'status') {
    let files: string[] = [];
    try {
      files = (await fs.readDir(vectorsDir(env.homedir)))
        .filter((entry) => entry.isFile && entry.name.endsWith('.jsonl'))
        .map((entry) => entry.name);
    } catch {
      files = [];
    }
    const payload = {
      provider: config.provider,
      localModel: config.local.model,
      remote: {
        enabled: config.remote.enabled,
        baseUrl: config.remote.baseUrl,
        model: config.remote.model,
        sendBody: config.remote.sendBody,
        apiKeyConfigured: Boolean(process.env['MANAGE_SKILLS_EMBEDDING_API_KEY']),
      },
      vectorThreshold: config.vectorThreshold,
      topK: config.topK,
      files,
    };
    if (options.json) {
      console.log(JSON.stringify(payload, null, 2));
    } else {
      console.log(`提供方：${config.provider}（本机模型 ${config.local.model}）`);
      if (config.provider === 'remote') {
        console.log(
          `远程端点：${config.remote.baseUrl || '未配置'} · 模型 ${config.remote.model} · 发送正文 ${
            config.remote.sendBody ? '是' : '否'
          } · 密钥 ${payload.remote.apiKeyConfigured ? '已配置' : '未配置'}`,
        );
      }
      console.log(`向量文件：${files.length ? files.join('、') : '无'}`);
    }
    return 0;
  }

  const index = await loadIndex(fs, indexPath(env.homedir));
  if (index.error) return fail(index.error);
  if (!index.index) return fail('索引不存在，请先运行 manage-skills scan');

  try {
    const embedding = await createCliEmbeddingProvider(config);
    const result = await ensureVectors({
      fs,
      records: index.index.skills,
      provider: embedding.provider,
      providerKind: embedding.providerKind,
      storeDir: vectorsDir(env.homedir),
      sendBody: embedding.sendBody,
      batchSize: config.batchSize,
    });
    const payload = {
      provider: embedding.providerKind,
      model: embedding.provider.modelId,
      dimension: result.dimension,
      embedded: result.embedded,
      reused: result.reused,
      indexPath: result.indexPath,
      warnings: result.warnings,
    };
    console.log(
      options.json
        ? JSON.stringify(payload, null, 2)
        : `向量重建完成：${result.embedded} 条新嵌入，${result.reused} 条复用，维度 ${result.dimension}，文件 ${result.indexPath}`,
    );
    return 0;
  } catch (error) {
    return fail(
      `向量重建失败：${error instanceof Error ? error.message : String(error)}（可用 --embedding off 跳过向量）`,
    );
  }
}