import {
  buildAuditReport,
  computeSimilarity,
  getSimilarityPrefs,
  joinPath,
  loadConfig,
  loadHistory,
  loadIndex,
  renderAuditMarkdown,
} from '@manage-skills/core';
import { createNodeFs } from '../io/node-fs.js';
import { createPlatformEnv } from '../io/env.js';
import { configPath, historyPath, indexPath, manageSkillsDir } from '../io/paths.js';

export interface AuditOptions {
  full?: boolean;
  json?: boolean;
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

  const similarity = await computeSimilarity(fs, loaded.index.skills, {
    cachePath: joinPath(manageSkillsDir(env.homedir), 'similarity.json'),
    ignoredPairs: prefs.ignoredPairs,
    showThreshold: prefs.showThreshold,
  });

  const history = await loadHistory(fs, historyPath(env.homedir));
  if (history.error) console.error(`[warn] ${history.error}`);

  const report = await buildAuditReport(loaded.index.skills, {
    full: options.full,
    readText: (path) => fs.readTextFile(path),
    similarityGroups: similarity.highConfidence,
    history: history.entries,
  });

  if (options.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(renderAuditMarkdown(report));
  }
  return 0;
}