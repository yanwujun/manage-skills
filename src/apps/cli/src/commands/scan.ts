import {
  buildSourceRecords,
  detectHistoryChanges,
  discoverInstances,
  findVersionDrifts,
  getSourcesConfig,
  loadHistory,
  loadIndex,
  loadSourcesState,
  mergeScan,
  persistHistoryEntries,
  resolveScanRoots,
  saveIndex,
  scanInstances,
  scanSourceRepo,
  sourceIdFor,
  type ManageSkillsConfig,
} from '@manage-skills/core';
import { createNodeFs } from '../io/node-fs.js';
import { createPlatformEnv } from '../io/env.js';
import {
  blobsDir,
  configPath,
  historyPath,
  indexPath,
  sourceCacheDir,
  sourcesStatePath,
} from '../io/paths.js';

export interface ScanOptions {
  cwd?: string;
  json?: boolean;
  pruneStale?: boolean;
}

export async function runScan(options: ScanOptions): Promise<number> {
  const startedAt = Date.now();
  const env = createPlatformEnv();
  const fs = createNodeFs();
  const cwd = options.cwd ?? process.cwd();

  let config: ManageSkillsConfig = {};
  const cfgPath = configPath(env.homedir);
  try {
    if (await fs.stat(cfgPath)) {
      config = JSON.parse(await fs.readTextFile(cfgPath)) as ManageSkillsConfig;
    }
  } catch (error) {
    console.error(`[warn] 配置读取失败，按默认继续：${error instanceof Error ? error.message : String(error)}`);
  }

  const base = discoverInstances(env, { cwd });
  const { instances, warnings } = resolveScanRoots(base, config, env);
  for (const warning of warnings) console.error(`[warn] ${warning}`);

  const records = await scanInstances(fs, instances, { caseInsensitive: env.platform === 'win32' });
  const idxPath = indexPath(env.homedir);
  const loaded = await loadIndex(fs, idxPath);
  if (loaded.error) {
    console.error(`索引不可用：${loaded.error}`);
    return 2;
  }

  const sources = getSourcesConfig(config);
  const sourceState = await loadSourcesState(fs, sourcesStatePath(env.homedir));
  if (sourceState.error) console.error(`[warn] ${sourceState.error}`);
  const scannedSourceIds = new Set<string>();
  for (const source of sources) {
    if (source.enabled === false) continue;
    const sourceId = sourceIdFor(source.url, source.id);
    const state = sourceState.state.sources[sourceId];
    if (!state?.confirmed) continue;
    const cacheDir = sourceCacheDir(env.homedir, sourceId);
    const stat = await fs.stat(cacheDir);
    if (!stat?.isDirectory) {
      console.error(`[warn] 源缓存不存在，保留旧索引：${sourceId}`);
      continue;
    }
    try {
      const scan = await scanSourceRepo(fs, cacheDir, {
        maxSkills: source.maxSkills ?? 1000,
      });
      for (const warning of scan.warnings) console.error(`[warn] ${sourceId}: ${warning}`);
      records.push(
        ...buildSourceRecords(
          { id: sourceId, url: source.url, label: source.label },
          cacheDir,
          scan.skills,
          scan.license,
          state,
        ),
      );
      scannedSourceIds.add(sourceId);
    } catch (error) {
      console.error(
        `[warn] 源扫描失败，保留旧索引：${sourceId}（${
          error instanceof Error ? error.message : String(error)
        }）`,
      );
    }
  }

  // 本次未成功扫描的源沿用旧索引条目，避免被 mergeScan 误标 stale。
  for (const record of loaded.index?.skills ?? []) {
    if (!record.sourceId || scannedSourceIds.has(record.sourceId)) continue;
    const stillConfigured = sources.some(
      (source) => sourceIdFor(source.url, source.id) === record.sourceId,
    );
    if (stillConfigured) records.push(record);
  }

  const merged = mergeScan(loaded.index, records);
  let index = merged;
  let stalePruned = 0;
  if (options.pruneStale) {
    const skills = merged.skills.filter((record) => !record.stale);
    stalePruned = merged.skills.length - skills.length;
    if (stalePruned > 0) index = { ...merged, skills };
  }
  await saveIndex(fs, idxPath, index);

  const histPath = historyPath(env.homedir);
  const loadedHistory = await loadHistory(fs, histPath);
  if (loadedHistory.error) console.error(`[warn] ${loadedHistory.error}`);

  const changes = detectHistoryChanges(records, loadedHistory.entries);
  const persisted = await persistHistoryEntries(
    fs,
    { historyPath: histPath, blobsDir: blobsDir(env.homedir) },
    changes,
    loadedHistory.entries,
  );
  for (const warning of persisted.warnings) console.error(`[warn] ${warning}`);

  const scannedPaths = new Set(records.map((record) => record.path));
  const versionDrift = findVersionDrifts([...loadedHistory.entries, ...persisted.added]).filter(
    (drift) => scannedPaths.has(drift.path),
  ).length;

  const summary = {
    instances: instances.length,
    skills: records.length,
    invalid: records.filter((record) => record.status === 'invalid').length,
    stale: index.skills.filter((record) => record.stale).length,
    stalePruned,
    historyAdded: persisted.added.length,
    versionDrift,
    elapsedMs: Date.now() - startedAt,
    index: idxPath,
    history: histPath,
  };

  if (options.json) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log(
      `实例 ${summary.instances} · 技能 ${summary.skills} · 无效 ${summary.invalid} · ` +
        `过期 ${summary.stale}${stalePruned > 0 ? `（已清理 ${stalePruned}）` : ''} · ` +
        `新增历史 ${summary.historyAdded} · 版本未升 ${summary.versionDrift} · ` +
        `耗时 ${(summary.elapsedMs / 1000).toFixed(1)}s`,
    );
    console.log(`索引：${summary.index}`);
    console.log(`历史：${summary.history}`);
    if (versionDrift > 0) {
      console.log(`提示：${versionDrift} 个技能内容已变但版本未升，可执行 manage-skills version bump <技能>`);
    }
  }
  return 0;
}