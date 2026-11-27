import {
  discoverInstances,
  refreshIndex,
  scanInstances,
  scanReadOnlyResources,
  type FileSystem,
  type PlatformEnv,
  type ReadOnlyResource,
  type SkillRecord,
} from '@manage-skills/core';
import {
  appPaths,
  createDir,
  readDir,
  readTextFile,
  removeFile,
  statPath,
  writeTextFileAtomic,
} from './fs';

/** 基于 Tauri 命令的 FileSystem 实现，供 core 引擎调用。 */
export function createDesktopFs(): FileSystem {
  return {
    async readFile(path) {
      return new TextEncoder().encode(await readTextFile(path));
    },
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
    writeTextFileAtomic: (path, content) => writeTextFileAtomic(path, content),
    mkdirp: (path) => createDir(path),
    removeFile: (path) => removeFile(path),
  };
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

  const instances = discoverInstances(env, {});
  const records = await scanInstances(fs, instances);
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
