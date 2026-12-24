import { promises as fsp } from 'node:fs';
import { dirname } from 'node:path';
import type { FileSystem } from '../../src/index.js';

/** 基于 node:fs 的实现，供基准测试与未来的 CLI 适配层参考。 */
export function createNodeFs(): FileSystem {
  return {
    async readFile(path) {
      const buffer = await fsp.readFile(path);
      return new Uint8Array(buffer);
    },
    async readTextFile(path) {
      return fsp.readFile(path, 'utf8');
    },
    async stat(path) {
      try {
        const stat = await fsp.stat(path);
        return {
          size: stat.size,
          mtimeMs: stat.mtimeMs,
          isFile: stat.isFile(),
          isDirectory: stat.isDirectory(),
          isSymbolicLink: stat.isSymbolicLink(),
        };
      } catch {
        return null;
      }
    },
    async readDir(path) {
      const entries = await fsp.readdir(path, { withFileTypes: true });
      const result = [];
      for (const entry of entries) {
        const isSymbolicLink = entry.isSymbolicLink();
        let isFile = entry.isFile();
        let isDirectory = entry.isDirectory();
        if (isSymbolicLink) {
          try {
            const target = await fsp.stat(`${path}/${entry.name}`);
            isFile = target.isFile();
            isDirectory = target.isDirectory();
          } catch {
            isFile = false;
            isDirectory = false;
          }
        }
        result.push({ name: entry.name, isFile, isDirectory, isSymbolicLink });
      }
      return result;
    },
    async writeTextFileAtomic(path, content) {
      const tmp = `${path}.tmp-${Date.now()}`;
      await fsp.writeFile(tmp, content, 'utf8');
      await fsp.rename(tmp, path);
    },
    async writeFileAtomic(path, content) {
      const tmp = `${path}.tmp-${Date.now()}`;
      await fsp.writeFile(tmp, content);
      await fsp.rename(tmp, path);
    },
    async writeTextFileExclusive(path, content) {
      try {
        const handle = await fsp.open(path, 'wx');
        try {
          await handle.writeFile(content, 'utf8');
        } finally {
          await handle.close();
        }
        return true;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false;
        throw error;
      }
    },
    async mkdirp(path) {
      await fsp.mkdir(path, { recursive: true });
    },
    async removeFile(path) {
      await fsp.rm(path, { force: true });
    },
    async lstat(path) {
      try {
        const stat = await fsp.lstat(path);
        return {
          size: stat.size,
          mtimeMs: stat.mtimeMs,
          isFile: stat.isFile(),
          isDirectory: stat.isDirectory(),
          isSymbolicLink: stat.isSymbolicLink(),
        };
      } catch {
        return null;
      }
    },
    async symlink(target, linkPath) {
      await fsp.symlink(target, linkPath);
    },
    async readlink(path) {
      return fsp.readlink(path);
    },
    async realpath(path) {
      try {
        return await fsp.realpath(path);
      } catch {
        return null;
      }
    },
  };
}

export { dirname };