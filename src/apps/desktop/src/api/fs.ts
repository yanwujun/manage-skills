import { invoke as tauriInvoke } from '@tauri-apps/api/core';

/**
 * 演示模式（VITE_DEMO=1）：命令转发到内存虚拟文件系统，供浏览器/容器内截图使用。
 * 正式构建里该分支是编译期常量 false，会被摇树移除。
 */
const DEMO_MODE = import.meta.env.VITE_DEMO === '1';

function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (!DEMO_MODE) return tauriInvoke<T>(command, args);
  return import('../demo/backend').then((module) => module.invokeDemo<T>(command, args));
}

export interface FsEntry {
  name: string;
  isFile: boolean;
  isDirectory: boolean;
  isSymbolicLink?: boolean;
}

export interface FileStat {
  size: number;
  mtimeMs: number;
  isFile: boolean;
  isDirectory: boolean;
  isSymlink: boolean;
}

export interface WslDistro {
  name: string;
  reachable: boolean;
  homes?: string[];
}

export interface AppPaths {
  home: string;
  manageSkillsDir: string;
  index: string;
  similarity: string;
  history: string;
  /** 共享配置（相似度偏好等，CLI 与桌面端共用） */
  config: string;
  /** 桌面端专属授权配置（已授权扫描根） */
  desktopSettings: string;
  version: string;
}

export const appPaths = (): Promise<AppPaths> => invoke<AppPaths>('app_paths');
/** 通过系统原生目录对话框选择并授权扫描根；取消返回 null。 */
export const pickScanRoot = (): Promise<string | null> => invoke<string | null>('pick_scan_root');
/** 通过系统原生目录对话框选择并授权本地 hub 目录；取消返回 null。 */
export const pickHubDir = (): Promise<string | null> => invoke<string | null>('pick_hub_dir');
/** 通过系统原生对话框选择并授权译文 JSON 文件；取消返回 null。 */
export const pickTranslationFile = (mode: 'import' | 'export'): Promise<string | null> =>
  invoke<string | null>('pick_translation_file', { mode });
export const listAllowedRoots = (): Promise<string[]> => invoke<string[]>('list_allowed_roots');
/** 移除已授权扫描根（同时更新桌面授权配置与共享 config.json）。 */
export const removeScanRoot = (path: string): Promise<void> => invoke('remove_scan_root', { path });
/** 重新读取 config.json 的 scanRoots，使共享扫描根立即参与读授权。 */
export const reloadScanRoots = (): Promise<void> => invoke('reload_scan_roots');
export const readDir = (path: string): Promise<FsEntry[]> => invoke('read_dir', { path });
/** 解析链接后的真实路径；目标不存在时返回 null。 */
export const realpath = (path: string): Promise<string | null> => invoke('realpath', { path });
export const statPath = (path: string): Promise<FileStat | null> => invoke('stat', { path });

/** 桌面端读取文件统一上限：2 MiB（与 Rust 命令、文本预览、主题洞察一致）。 */
export const MAX_DESKTOP_FILE_BYTES = 2 * 1024 * 1024;

/** 读取前检查大小，避免把超大技能文件整体读入内存。 */
async function assertReadableSize(path: string): Promise<void> {
  const stat = await statPath(path).catch(() => null);
  if (stat?.isFile && stat.size > MAX_DESKTOP_FILE_BYTES) {
    throw new Error(`文件超过 2 MB 大小上限，已拒绝读取：${path}`);
  }
}

export async function readTextFile(path: string): Promise<string> {
  await assertReadableSize(path);
  return invoke<string>('read_text_file', { path });
}

/** 读取原始字节（扫描/同步需要保留 hash 与备份字节原文）；超过统一上限时拒绝读取。 */
export async function readFileBytes(path: string): Promise<Uint8Array> {
  await assertReadableSize(path);
  const bytes = await invoke<number[]>('read_file_bytes', { path });
  return Uint8Array.from(bytes);
}

export interface TextPreview {
  text: string;
  truncated: boolean;
  size: number;
}

export const readTextFilePreview = (path: string): Promise<TextPreview> =>
  invoke<TextPreview>('read_text_file_preview', { path });

function humanSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** 详情/对比页使用：最多读取 2 MB，超出部分明确提示，避免超大文件卡住 WebView。 */
export async function readTextForDisplay(path: string): Promise<string> {
  const preview = await readTextFilePreview(path);
  if (!preview.truncated) return preview.text;
  return `${preview.text}\n\n[文件共 ${humanSize(preview.size)}，仅显示前 2 MB。完整内容请用外部编辑器打开。]`;
}
/** 在系统文件管理器中打开文件所在目录（仅限已授权读取路径）。 */
export const revealInFolder = (path: string): Promise<void> =>
  invoke('reveal_in_folder', { path });
export const listWslDistros = (): Promise<WslDistro[]> => invoke('list_wsl_distros');
export const writeTextFileAtomic = (path: string, content: string): Promise<void> =>
  invoke('write_text_file_atomic', { path, content });
export const writeFileAtomicBytes = (path: string, content: Uint8Array): Promise<void> =>
  invoke('write_file_atomic_bytes', { path, content: Array.from(content) });
/** 独占创建文件：已存在返回 false 且不覆盖原内容（同步执行锁使用）。 */
export const writeTextFileExclusive = (path: string, content: string): Promise<boolean> =>
  invoke<boolean>('write_text_file_exclusive', { path, content });
export const createDir = (path: string): Promise<void> => invoke('create_dir', { path });
export const copyFile = (from: string, to: string): Promise<void> =>
  invoke('copy_file', { from, to });
export const removeFile = (path: string): Promise<void> => invoke('remove_file', { path });
/** 递归删除目录：仅允许 ~/.manage-skills 内（备份清理等场景）。 */
export const removeDir = (path: string): Promise<void> => invoke('remove_dir', { path });

/** 译文导入/导出：读写前须已通过原生选择器授权对应 JSON（仅本次会话有效）。 */
export const readTranslationFile = (path: string): Promise<string> =>
  invoke<string>('read_translation_file', { path });
export const writeTranslationFile = (path: string, content: string): Promise<void> =>
  invoke('write_translation_file', { path, content });

export interface GitStatusInfo {
  branch: string;
  dirty: number;
}

export const gitSourceClone = (url: string, dir: string): Promise<void> =>
  invoke('git_source_clone', { url, dir });
export const gitSourcePull = (dir: string): Promise<void> =>
  invoke('git_source_pull', { dir });
export const gitSourceHead = (dir: string): Promise<string> =>
  invoke<string>('git_source_head', { dir });
export const gitSourceDiff = (dir: string, from: string, to: string): Promise<string[]> =>
  invoke<string[]>('git_source_diff', { dir, from, to });
export const gitStatus = (dir: string): Promise<GitStatusInfo> =>
  invoke<GitStatusInfo>('git_status', { dir });
export const copyDir = (from: string, to: string, replace: boolean): Promise<{ files: number }> =>
  invoke('copy_dir', { from, to, replace });

export const embeddingKeySet = (key: string): Promise<void> =>
  invoke('embedding_key_set', { key });
export const embeddingKeyGet = (): Promise<string | null> =>
  invoke<string | null>('embedding_key_get');
export const embeddingKeyClear = (): Promise<void> => invoke('embedding_key_clear');
