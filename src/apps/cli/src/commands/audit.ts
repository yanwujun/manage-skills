import {
  buildAuditReport,
  computeSimilarity,
  getEmbeddingConfig,
  getSimilarityPrefs,
  joinPath,
  loadAuditSuppressions,
  loadConfig,
  loadHistory,
  loadIndex,
  renderAuditMarkdown,
  type SimilarityVectorOptions,
} from '@manage-skills/core';
import { createNodeFs } from '../io/node-fs.js';
import { createPlatformEnv } from '../io/env.js';
import { createCliEmbeddingProvider } from '../io/embedding.js';
import {
  auditSuppressionsPath,
  configPath,
  historyPath,
  indexPath,
  manageSkillsDir,
  vectorsDir,
} from '../io/paths.js';

export interface AuditOptions {
  full?: boolean;
  json?: boolean;
  embedding?: string;
}

export async function runAudit(options: AuditOptions): Promise<number> {
  const env = createPlatformEnv();
  const fs = createNodeFs();
  const loaded = await loadIndex(fs, indexPath(env.homedir));
  if (!loaded.index) {
    console.error('索引不存在，请先运行 manage-skills scan');
    return 1;
  }

  // 相似度偏好与桌面端共享（config.json 的 similarity 字段），忽略对与阈值在此生效
  const configLoaded = await loadConfig(fs, configPath(env.homedir));
  if (configLoaded.error) console.error(`[warn] ${configLoaded.error}，已使用默认相似度偏好`);
  const prefs = getSimilarityPrefs(configLoaded.config);

  let vector: SimilarityVectorOptions | undefined;
  if (options.embedding !== 'off') {
    const embeddingConfig = getEmbeddingConfig(configLoaded.config);
    try {
      const embedding = await createCliEmbeddingProvider(embeddingConfig);
      vector = {
        provider: embedding.provider,
        providerKind: embedding.providerKind,
        storeDir: vectorsDir(env.homedir),
        sendBody: embedding.sendBody,
        threshold: embeddingConfig.vectorThreshold,
        topK: embeddingConfig.topK,
        maxCandidatesPerSkill: embeddingConfig.maxCandidatesPerSkill,
        batchSize: embeddingConfig.batchSize,
      };
    } catch (error) {
      console.error(
        `[warn] 向量信号不可用，按词法计算：${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  const similarity = await computeSimilarity(fs, loaded.index.skills, {
    cachePath: joinPath(manageSkillsDir(env.homedir), 'similarity.json'),
    ignoredPairs: prefs.ignoredPairs,
    showThreshold: prefs.showThreshold,
    ...(vector ? { vector } : {}),
  });

  if (similarity.vectorError) {
    console.error(`[warn] 向量信号不可用，已按词法输出：${similarity.vectorError}`);
  }

  const history = await loadHistory(fs, historyPath(env.homedir));
  if (history.error) console.error(`[warn] ${history.error}`);

  const suppressions = await loadAuditSuppressions(fs, auditSuppressionsPath(env.homedir));
  if (suppressions.error) console.error(`[warn] ${suppressions.error}`);

  const report = await buildAuditReport(loaded.index.skills, {
    full: options.full,
    readText: (path) => fs.readTextFile(path),
    similarityGroups: similarity.highConfidence,
    history: history.entries,
    suppressions: suppressions.entries,
  });

  if (options.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(renderAuditMarkdown(report));
  }
  return 0;
}