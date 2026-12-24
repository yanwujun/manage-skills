import {
  addScanRoot,
  discoverInstances,
  buildSourceRecords,
  getSourcesConfig,
  joinPath,
  loadConfig,
  loadIndex,
  loadSourcesState,
  refreshIndex,
  removeScanRoot,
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
  readDir,
  readFileBytes,
  readTextFile,
  realpath,
  reloadScanRoots,
  removeDir,
  removeFile,
  statPath,
  writeFileAtomicBytes,
  writeTextFileAtomic,
} from './fs';

/** 基于 Tauri 命令的 FileSystem 实现，供 core 引擎调用。 */
export function createDesktopFs(): FileSystem {
  return {
    readFile: (path) => readFileBytes(path),
    readTextFile: (path) => readTextFile(path),
    async stat(path) {
      const stat = await statPath(path);
      if (!stat) return null;
      return {
        size: stat.size,
        mtimeMs: stat.mtimeMs,
        isFile: stat.isFile,
        isDirectory: stat.isDirectory,
        isSymbolicLink: stat.isSymlink,
      };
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

/** 添加扫描根：先写共享 config.json 的 scanRoots，再授权读取，保证 CLI 与桌面端一致。 */
export async function addDesktopScanRoot(path: string): Promise<void> {
  const paths = await appPaths();
  await addScanRoot(
    createDesktopFs(),
    paths.config,
    { path, agent: 'custom', label: '自定义扫描根' },
    { caseInsensitive: true },
  );
  await reloadScanRoots();
}

/** 移除扫描根：同步删除共享 config.json 中的条目并刷新读授权。 */
export async function removeDesktopScanRoot(path: string): Promise<void> {
  const paths = await appPaths();
  await removeScanRoot(createDesktopFs(), paths.config, path, { caseInsensitive: true });
  await reloadScanRoots();
}

/** 扫描全部 agent 目录并刷新索引：先读既有索引，保留标签与 stale 元数据。 */
export async function scanAndSaveIndex(): Promise<{ skills: SkillRecord[]; scanned: number }> {
  const paths = await appPaths();
  const fs = createDesktopFs();
  const env: PlatformEnv = {
    platform: 'win32',
    homedir: paths.home,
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

  return { skills: index.skills, scanned: records.length };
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
