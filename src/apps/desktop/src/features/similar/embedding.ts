import {
  createConfiguredProvider,
  ensureVectors,
  getEmbeddingConfig,
  joinPath,
  loadConfig,
  type SkillRecord,
} from '@manage-skills/core';
import { appPaths, embeddingKeyGet } from '../../api/fs';
import { createDesktopFs } from '../../api/adapter';
import { createDesktopLocalEncoder } from './local-embedding';

export interface DesktopVectors {
  vectors: Record<string, number[]>;
  modelId: string;
  dimension: number;
  threshold: number;
  topK: number;
  maxCandidates: number;
}

/** 使用桌面端配置计算缺失向量；本机模型未接入时抛错，由调用方降级为词法。 */
export async function computeDesktopVectors(records: SkillRecord[]): Promise<DesktopVectors> {
  const paths = await appPaths();
  const fs = createDesktopFs();
  const loaded = await loadConfig(fs, paths.config);
  if (loaded.error) throw new Error(loaded.error);
  const config = getEmbeddingConfig(loaded.config);
  const apiKey = config.provider === 'remote' ? await embeddingKeyGet().catch(() => null) : undefined;
  const localEncoder =
    config.provider === 'local'
      ? await createDesktopLocalEncoder(config.local.model)
      : undefined;
  const provider = await createConfiguredProvider(config, {
    apiKey: apiKey ?? undefined,
    localEncoder,
  });
  const result = await ensureVectors({
    fs,
    records,
    provider,
    providerKind: config.provider,
    storeDir: joinPath(paths.manageSkillsDir, 'vectors'),
    sendBody: config.provider === 'local' ? true : config.remote.sendBody,
    batchSize: config.batchSize,
  });
  return {
    vectors: Object.fromEntries(result.vectors),
    modelId: provider.modelId,
    dimension: result.dimension,
    threshold: config.vectorThreshold,
    topK: config.topK,
    maxCandidates: config.maxCandidatesPerSkill,
  };
}

export async function embeddingSettingsSnapshot(): Promise<{
  provider: 'local' | 'remote';
  localModel: string;
  remoteEnabled: boolean;
  baseUrl: string;
  model: string;
  sendBody: boolean;
  keyConfigured: boolean;
  plaintextApiKeyIgnored: boolean;
  dimension: number | null;
}> {
  const paths = await appPaths();
  const fs = createDesktopFs();
  const loaded = await loadConfig(fs, paths.config);
  if (loaded.error) throw new Error(loaded.error);
  const config = getEmbeddingConfig(loaded.config);
  const key = await embeddingKeyGet().catch(() => null);
  let dimension: number | null = null;
  try {
    const files = await fs.readDir(joinPath(paths.manageSkillsDir, 'vectors'));
    for (const file of files) {
      const match = /-(\d+)\.jsonl$/.exec(file.name);
      if (match) dimension = Number.parseInt(match[1]!, 10);
    }
  } catch {
    dimension = null;
  }
  return {
    provider: config.provider,
    localModel: config.local.model,
    remoteEnabled: config.remote.enabled,
    baseUrl: config.remote.baseUrl,
    model: config.remote.model,
    sendBody: config.remote.sendBody,
    keyConfigured: Boolean(key),
    plaintextApiKeyIgnored: config.remote.plaintextApiKeyIgnored,
    dimension,
  };
}