import {
  copyFile,
  lstat,
  mkdir,
  open,
  readFile,
  readdir,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises';
import { dirname, join } from 'node:path';

export interface NodeTauriBackendOptions {
  home: string;
  allowedRoots?: string[];
  /** 模拟 `list_wsl_distros` 的返回（含 homes 的 WSL 发行版列表） */
  wslDistros?: Array<{ name: string; reachable: boolean; homes?: string[] }>;
  /** 把 WSL UNC 前缀映射到本机临时目录，便于测试 WSL home 扫描 */
  wslPathMap?: Record<string, string>;
  /** 返回 true 时对应的文件写入命令抛出错误（用于验证历史写入失败告警） */
  failWrite?: (path: string) => boolean;
}

export type NodeTauriHandler = (args: Record<string, unknown>) => unknown;

function requirePath(args: Record<string, unknown>): string {
  const value = args.path;
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error('缺少路径参数');
  }
  return value;
}

function requireString(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  if (typeof value !== 'string') {
    throw new Error(`缺少字符串参数：${key}`);
  }
  return value;
}

/** 用 node:fs 模拟桌面端 Tauri 命令，供 API 层测试使用。 */
export function createNodeTauriHandlers(
  options: NodeTauriBackendOptions,
): Record<string, NodeTauriHandler> {
  const home = options.home;
  const manage = join(home, '.manage-skills');

  const mapPath = (path: string): string => {
    const lower = path.toLowerCase();
    for (const [prefix, target] of Object.entries(options.wslPathMap ?? {})) {
      if (lower.startsWith(prefix.toLowerCase())) {
        return `${target}${path.slice(prefix.length)}`;
      }
    }
    return path;
  };

  const failWrite = (path: string): void => {
    if (options.failWrite?.(path)) {
      throw new Error(`模拟写入失败：${path}`);
    }
  };

  return {
    app_paths: () => ({
      home,
      manageSkillsDir: manage,
      index: join(manage, 'index.json'),
      similarity: join(manage, 'similarity.json'),
      history: join(manage, 'history.jsonl'),
      config: join(manage, 'config.json'),
      desktopSettings: join(manage, 'desktop-settings.json'),
      version: '0.0.1',
    }),
    list_allowed_roots: () => [...(options.allowedRoots ?? [])],
    list_wsl_distros: () => [...(options.wslDistros ?? [])],
    stat: async (args) => {
      try {
        const info = await lstat(mapPath(requirePath(args)));
        return {
          size: info.size,
          mtimeMs: info.mtimeMs,
          isFile: info.isFile(),
          isDirectory: info.isDirectory(),
          isSymlink: info.isSymbolicLink(),
        };
      } catch {
        return null;
      }
    },
    read_dir: async (args) => {
      const entries = await readdir(mapPath(requirePath(args)), { withFileTypes: true });
      return entries.map((entry) => ({
        name: entry.name,
        isFile: entry.isFile(),
        isDirectory: entry.isDirectory(),
        isSymbolicLink: entry.isSymbolicLink(),
      }));
    },
    read_file_bytes: async (args) => Array.from(await readFile(mapPath(requirePath(args)))),
    read_text_file: async (args) => readFile(mapPath(requirePath(args)), 'utf8'),
    realpath: async (args) => {
      try {
        return await realpath(mapPath(requirePath(args)));
      } catch {
        return null;
      }
    },
    write_text_file_atomic: async (args) => {
      const path = requirePath(args);
      failWrite(path);
      const content = requireString(args, 'content');
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, content, 'utf8');
    },
    write_file_atomic_bytes: async (args) => {
      const path = requirePath(args);
      failWrite(path);
      const content = args.content;
      if (!Array.isArray(content)) throw new Error('content 必须是字节数组');
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, Uint8Array.from(content as number[]));
    },
    write_text_file_exclusive: async (args) => {
      const path = requirePath(args);
      failWrite(path);
      const content = requireString(args, 'content');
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
    create_dir: async (args) => {
      await mkdir(requirePath(args), { recursive: true });
    },
    remove_file: async (args) => {
      await rm(requirePath(args), { force: true });
    },
    remove_dir: async (args) => {
      await rm(requirePath(args), { recursive: true, force: true });
    },
    copy_file: async (args) => {
      const from = requireString(args, 'from');
      const to = requireString(args, 'to');
      failWrite(to);
      await mkdir(dirname(to), { recursive: true });
      await copyFile(from, to);
    },
  };
}
