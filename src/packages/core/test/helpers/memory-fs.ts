import { baseName, dirName, normalizePath, utf8Encode } from '../../src/index.js';
import type { FileSystem } from '../../src/index.js';

export interface MemoryFs {
  fs: FileSystem;
  writes: string[];
  files: Map<string, string>;
  links: Map<string, string>;
}

function isUnderOrEqual(path: string, base: string): boolean {
  return path === base || path.startsWith(`${base}/`) || path.startsWith(`${base}\\`);
}

/** 内存文件系统：用于扫描、索引与只读守护测试。 */
export function createMemoryFs(
  initial: Record<string, string> = {},
  initialLinks: Record<string, string> = {},
): MemoryFs {
  const files = new Map<string, string>(
    Object.entries(initial).map(([path, content]) => [normalizePath(path), content]),
  );
  const links = new Map<string, string>(
    Object.entries(initialLinks).map(([linkPath, target]) => [normalizePath(linkPath), normalizePath(target)]),
  );
  const dirs = new Set<string>();
  for (const path of [...files.keys(), ...links.keys()]) {
    let dir = dirName(path);
    while (dir && dir !== '/' && dir !== '\\' && !dirs.has(dir)) {
      dirs.add(dir);
      dir = dirName(dir);
    }
  }

  const writes: string[] = [];

  /** 按最长链接前缀解析真实路径；遇环时停止并返回当前路径。 */
  const resolvePath = (path: string): string => {
    let current = normalizePath(path);
    const seen = new Set<string>();
    for (;;) {
      if (seen.has(current)) return current;
      seen.add(current);
      let matched: [string, string] | undefined;
      for (const [link, target] of links) {
        if (!isUnderOrEqual(current, link)) continue;
        if (!matched || link.length > matched[0].length) matched = [link, target];
      }
      if (!matched) return current;
      current = normalizePath(`${matched[1]}${current.slice(matched[0].length)}`);
    }
  };

  const readContent = (path: string): string | undefined => files.get(resolvePath(path));

  const fs: FileSystem = {
    async readFile(path) {
      const content = readContent(path);
      if (content === undefined) throw new Error(`文件不存在：${path}`);
      return utf8Encode(content);
    },
    async readTextFile(path) {
      const content = readContent(path);
      if (content === undefined) throw new Error(`文件不存在：${path}`);
      return content;
    },
    async stat(path) {
      const normalized = normalizePath(path);
      const resolved = resolvePath(normalized);
      const isSymbolicLink = resolved !== normalized;
      const content = files.get(resolved);
      if (content !== undefined) {
        return {
          size: utf8Encode(content).length,
          mtimeMs: 1000,
          isFile: true,
          isDirectory: false,
          isSymbolicLink,
        };
      }
      if (dirs.has(resolved)) {
        return { size: 0, mtimeMs: 1000, isFile: false, isDirectory: true, isSymbolicLink };
      }
      return null;
    },
    async lstat(path) {
      const normalized = normalizePath(path);
      if (links.has(normalized)) {
        return { size: 0, mtimeMs: 1000, isFile: false, isDirectory: false, isSymbolicLink: true };
      }
      return this.stat(normalized);
    },
    async readDir(path) {
      const parent = resolvePath(path);
      const entries = new Map<string, { isFile: boolean; isDirectory: boolean; isSymbolicLink: boolean }>();
      for (const file of files.keys()) {
        if (dirName(file) === parent) {
          entries.set(baseName(file), { isFile: true, isDirectory: false, isSymbolicLink: false });
        }
      }
      for (const dir of dirs) {
        if (dirName(dir) === parent) {
          entries.set(baseName(dir), { isFile: false, isDirectory: true, isSymbolicLink: false });
        }
      }
      for (const link of links.keys()) {
        if (dirName(link) !== parent) continue;
        const target = resolvePath(link);
        entries.set(baseName(link), {
          isFile: files.has(target),
          isDirectory: dirs.has(target),
          isSymbolicLink: true,
        });
      }
      return [...entries].map(([name, entry]) => ({ name, ...entry }));
    },
    async writeTextFileAtomic(path, content) {
      writes.push(normalizePath(path));
      files.set(normalizePath(path), content);
    },
    async writeTextFileExclusive(path, content) {
      const normalized = normalizePath(path);
      if (files.has(normalized) || links.has(normalized) || dirs.has(normalized)) return false;
      writes.push(normalized);
      files.set(normalized, content);
      return true;
    },
    async mkdirp(path) {
      dirs.add(normalizePath(path));
    },
    async removeFile(path) {
      const normalized = normalizePath(path);
      files.delete(normalized);
      links.delete(normalized);
    },
    async removeDir(path) {
      const normalized = normalizePath(path);
      const inside = (candidate: string): boolean => isUnderOrEqual(candidate, normalized);
      for (const key of [...files.keys()]) if (inside(key)) files.delete(key);
      for (const key of [...links.keys()]) if (inside(key)) links.delete(key);
      for (const dir of [...dirs]) if (inside(dir)) dirs.delete(dir);
    },
    async symlink(target, linkPath) {
      const normalized = normalizePath(linkPath);
      links.set(normalized, normalizePath(target));
    },
    async readlink(path) {
      const target = links.get(normalizePath(path));
      if (!target) throw new Error(`不是符号链接：${path}`);
      return target;
    },
    async realpath(path) {
      const normalized = normalizePath(path);
      const resolved = resolvePath(normalized);
      if (files.has(resolved) || dirs.has(resolved)) return resolved;
      return null;
    },
  };

  return { fs, writes, files, links };
}