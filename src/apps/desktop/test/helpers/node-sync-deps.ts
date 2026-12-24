import { lstat, mkdir, open, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { SyncFsDeps } from '../../src/features/sync/execute';

/** 基于 node:fs 的 SyncFsDeps，仅用于在临时目录中验证同步/归档/恢复链路。 */
export function createNodeDeps(manageSkillsDir: string): SyncFsDeps {
  return {
    async getManageSkillsDir() {
      return manageSkillsDir;
    },
    async readFileBytes(path: string) {
      return new Uint8Array(await readFile(path));
    },
    async statPath(path: string) {
      try {
        const info = await lstat(path);
        return {
          size: info.size,
          mtimeMs: info.mtimeMs,
          isFile: info.isFile(),
          isSymbolicLink: info.isSymbolicLink(),
        };
      } catch {
        return null;
      }
    },
    async createDir(path: string) {
      await mkdir(path, { recursive: true });
    },
    async copyFile(from: string, to: string) {
      await mkdir(dirname(to), { recursive: true });
      await writeFile(to, await readFile(from));
    },
    async writeTextFileAtomic(path: string, content: string) {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, content, 'utf8');
    },
    async writeFileAtomicBytes(path: string, content: Uint8Array) {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, content);
    },
    async writeTextFileExclusive(path: string, content: string) {
      await mkdir(dirname(path), { recursive: true });
      try {
        const handle = await open(path, 'wx');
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
    async removeFile(path: string) {
      await rm(path, { force: true });
    },
  };
}
