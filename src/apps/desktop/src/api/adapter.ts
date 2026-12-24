import {
  discoverInstances,
  buildSourceRecords,
  getSourcesConfig,
  joinPath,
  loadConfig,
  loadIndex,
  loadSourcesState,
  refreshIndex,
  resolveScanRoots,
  scanInstances,
  scanReadOnlyResources,
  scanSourceRepo,
  sourceIdFor,
  type FileSystem,
  type PlatformEnv,
  type ReadOnlyResource,
  type SkillRecord,
} from '@manage-skills/core';
import {
  appPaths,
  createDir,
  listWslDistros,
  readDir,
  readFileBytes,
  readTextFile,
  realpath,
  removeDir,
  removeFile,
  statPath,
  writeFileAtomicBytes,
  writeTextFileAtomic,
} from './fs';
import type { FileStat as DesktopFileStat } from './fs';
import {
  historyStorageFor,
  recordScanHistory,
  recordSyncHistory,
  type RecordHistoryResult,
  type SyncHistoryQueueItem,
  type SyncHistoryResult,
} from '../features/history/record';

function mapFileStat(stat: DesktopFileStat | null) {
  if (!stat) return null;
  return {
    size: stat.size,
    mtimeMs: stat.mtimeMs,
    isFile: stat.isFile,
    isDirectory: stat.isDirectory,
    isSymbolicLink: stat.isSymlink,
  };
}

/**
 * 基于 Tauri 命令的 FileSystem 实现，供 core 引擎调用。
 * readFile/readTextFile 统一走 fs.ts 的有界读取：读取前按 stat.size 校验 2 MiB 上限，
 * 超限直接抛错，由扫描器按单文件 read-failed 跳过，其余技能继续。
 */
export function createDesktopFs(): FileSystem {
  return {
    readFile: (path) => readFileBytes(path),
    readTextFile: (path) => readTextFile(path),
    async stat(path) {
      return mapFileStat(await statPath(path));
    },
    async lstat(path) {
      return mapFileStat(await statPath(path));
    },
    readDir: (path) => readDir(path),
    realpath: (path) => realpath(path),
    writeTextFileAtomic: (path, content) => writeTextFileAtomic(path, content),
    writeFileAtomic: (path, content) => writeFileAtomicBytes(path, content),
    mkdirp: (path) => createDir(path),
    removeFile: (path) => removeFile(path),
    removeDir: (path) => removeDir(path),
  };
}

/** 扫描全部 agent 目录并刷新索引：先读既有索引，保留标签与 stale 元数据。 */
export async function scanAndSaveIndex(): Promise<{
  skills: SkillRecord[];
  scanned: number;
  historyAdded?: number;
  historyWarnings?: string[];
}> {
  const paths = await appPaths();
  const fs = createDesktopFs();
  const wslHomes = (await listWslDistros().catch(() => []))
    .filter((distro) => distro.reachable)
    .flatMap((distro) => distro.homes ?? []);
  const env: PlatformEnv = {
    platform: 'win32',
    homedir: paths.home,
    wslHomes,
    pathExists: () => true,
  };

  const loadedConfig = await loadConfig(fs, paths.config);
  const resolved = resolveScanRoots(discoverInstances(env, {}), loadedConfig.config, env);
  const records = await scanInstances(fs, resolved.instances, { caseInsensitive: env.platform === 'win32' });

  const sources = getSourcesConfig(loadedConfig.config);
  const sourceState = await loadSourcesState(fs, joinPath(paths.manageSkillsDir, 'sources-state.json'));
  const scannedSourceIds = new Set<string>();
  for (const source of sources) {
    if (source.enabled === false) continue;
    const id = sourceIdFor(source.url, source.id);
    const state = sourceState.state.sources[id];
    if (!state?.confirmed) continue;
    const cacheDir = joinPath(paths.manageSkillsDir, 'cache', 'sources', id);
    const stat = await fs.stat(cacheDir).catch(() => null);
    if (!stat?.isDirectory) continue;
    try {
      const scan = await scanSourceRepo(fs, cacheDir, { maxSkills: source.maxSkills ?? 1000 });
      records.push(
        ...buildSourceRecords(
          { id, url: source.url, label: source.label },
          cacheDir,
          scan.skills,
          scan.license,
          state,
        ),
      );
      scannedSourceIds.add(id);
    } catch {
      // 单个源扫描失败时保留旧索引，不影响本机技能
    }
  }

  const previous = await loadIndex(fs, paths.index);
  for (const record of previous.index?.skills ?? []) {
    if (!record.sourceId || scannedSourceIds.has(record.sourceId)) continue;
    if (sources.some((source) => sourceIdFor(source.url, source.id) === record.sourceId)) {
      records.push(record);
    }
  }

  const index = await refreshIndex(fs, paths.index, records);

  let historyAdded = 0;
  const historyWarnings: string[] = [];
  try {
    const history = await recordScanHistory(
      fs,
      historyStorageFor(paths.manageSkillsDir, paths.history),
      records,
    );
    historyAdded = history.added;
    historyWarnings.push(...history.warnings);
  } catch (error) {
    historyWarnings.push(`扫描历史写入失败：${error instanceof Error ? error.message : String(error)}`);
  }

  return {
    skills: index.skills,
    scanned: records.length,
    historyAdded,
    ...(historyWarnings.length > 0 ? { historyWarnings } : {}),
  };
}

/**
 * 同步执行完成后写入 created/updated 目标的 cause: sync 历史。
 * 失败只返回 warnings，不抛出，避免影响同步结果展示。
 */
export async function recordDesktopSyncHistory(
  queue: readonly SyncHistoryQueueItem[],
  results: readonly SyncHistoryResult[],
): Promise<RecordHistoryResult> {
  try {
    const paths = await appPaths();
    return await recordSyncHistory(
      createDesktopFs(),
      historyStorageFor(paths.manageSkillsDir, paths.history),
      queue,
      results,
    );
  } catch (error) {
    return {
      added: 0,
      warnings: [`同步历史写入失败：${error instanceof Error ? error.message : String(error)}`],
    };
  }
}

/**
 * 扫描 5 类只读资源。单个路径被后端拒绝（如 `~/.claude.json` 之外的主目录文件）
 * 或不存在时按「不存在」处理，不影响其它资源的列出。
 */
export async function scanReadOnlyResourcesSafely(): Promise<ReadOnlyResource[]> {
  const paths = await appPaths();
  const base = createDesktopFs();
  const tolerant: FileSystem = {
    ...base,
    async stat(path) {
      try {
        return await base.stat(path);
      } catch {
        return null;
      }
    },
    async readDir(path) {
      try {
        return await base.readDir(path);
      } catch {
        return [];
      }
    },
  };
  return scanReadOnlyResources(tolerant, { homedir: paths.home });
}
