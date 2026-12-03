import { dirName } from '../utils/path.js';
import type { FileSystem, FileSystemReader } from '../utils/fs.js';

export const SOURCES_STATE_FILE_NAME = 'sources-state.json';
export const SOURCES_STATE_VERSION = 1;

/** 单个技能的审阅基准。 */
export interface SourceSkillReviewState {
  /** 上次确认时的技能目录内容 hash */
  hash: string;
  /** 上次确认时的 commit */
  reviewedCommit: string;
}

/** 单个源仓库的拉取与审阅状态。 */
export interface SourcePullState {
  confirmed: boolean;
  lastSuccessAt?: string;
  headCommit?: string;
  error?: string | null;
  /** 首次接入摘要：技能数与许可证，确认后保留 */
  pending?: {
    skillCount: number;
    license: string | null;
  };
  /** 仓库内相对路径 → 审阅基准 */
  skills: Record<string, SourceSkillReviewState>;
}

/** `~/.manage-skills/sources-state.json` 的结构。 */
export interface SourcesStateFile {
  version: number;
  sources: Record<string, SourcePullState>;
}

export interface LoadSourcesStateResult {
  state: SourcesStateFile;
  /** 文件存在但无法解析时给出错误；调用方不得覆盖 */
  error?: string;
}

function emptyState(): SourcesStateFile {
  return { version: SOURCES_STATE_VERSION, sources: {} };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeSource(raw: unknown): SourcePullState | null {
  if (!isRecord(raw)) return null;
  const skills: Record<string, SourceSkillReviewState> = {};
  if (isRecord(raw['skills'])) {
    for (const [path, value] of Object.entries(raw['skills'])) {
      if (!isRecord(value)) continue;
      const hash = typeof value['hash'] === 'string' ? value['hash'] : '';
      const reviewedCommit =
        typeof value['reviewedCommit'] === 'string' ? value['reviewedCommit'] : '';
      if (!hash || !reviewedCommit) continue;
      skills[path] = { hash, reviewedCommit };
    }
  }
  const state: SourcePullState = {
    confirmed: raw['confirmed'] === true,
    skills,
  };
  if (typeof raw['lastSuccessAt'] === 'string') state.lastSuccessAt = raw['lastSuccessAt'];
  if (typeof raw['headCommit'] === 'string') state.headCommit = raw['headCommit'];
  if (raw['error'] === null || typeof raw['error'] === 'string') {
    state.error = raw['error'] as string | null;
  }
  if (isRecord(raw['pending'])) {
    const count = raw['pending']['skillCount'];
    const license = raw['pending']['license'];
    if (typeof count === 'number' && Number.isInteger(count) && count >= 0) {
      state.pending = {
        skillCount: count,
        license: typeof license === 'string' ? license : null,
      };
    }
  }
  return state;
}

/** 读取源状态；文件不存在时返回空状态。 */
export async function loadSourcesState(
  fs: FileSystemReader,
  path: string,
): Promise<LoadSourcesStateResult> {
  const stat = await fs.stat(path);
  if (!stat || !stat.isFile) return { state: emptyState() };
  try {
    const data: unknown = JSON.parse(await fs.readTextFile(path));
    if (!isRecord(data)) return { state: emptyState(), error: 'sources-state.json 顶层必须是对象' };
    if (data['version'] !== SOURCES_STATE_VERSION) {
      return {
        state: emptyState(),
        error: `不支持的 sources-state 版本：${String(data['version'])}`,
      };
    }
    const sources: Record<string, SourcePullState> = {};
    if (isRecord(data['sources'])) {
      for (const [id, raw] of Object.entries(data['sources'])) {
        const normalized = normalizeSource(raw);
        if (normalized) sources[id] = normalized;
      }
    }
    return { state: { version: SOURCES_STATE_VERSION, sources } };
  } catch (error) {
    return {
      state: emptyState(),
      error: `sources-state 读取失败：${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

/** 原子写入源状态。 */
export async function saveSourcesState(
  fs: FileSystem,
  path: string,
  state: SourcesStateFile,
): Promise<void> {
  if (state.version !== SOURCES_STATE_VERSION) {
    throw new Error(`拒绝写入不支持的 sources-state 版本：${state.version}`);
  }
  await fs.mkdirp(dirName(path));
  await fs.writeTextFileAtomic(path, `${JSON.stringify(state, null, 2)}\n`);
}

/** 读取单个源状态；不存在时返回 null。 */
export async function getSourceState(
  fs: FileSystemReader,
  path: string,
  sourceId: string,
): Promise<SourcePullState | null> {
  const loaded = await loadSourcesState(fs, path);
  return loaded.state.sources[sourceId] ?? null;
}

/** 合并更新单个源状态；文件损坏时拒绝写入。 */
export async function updateSourceState(
  fs: FileSystem,
  path: string,
  sourceId: string,
  patch: Partial<SourcePullState>,
): Promise<SourcePullState> {
  const loaded = await loadSourcesState(fs, path);
  if (loaded.error) throw new Error(`${loaded.error}；已取消写入以保护原文件`);
  const current = loaded.state.sources[sourceId] ?? { confirmed: false, skills: {} };
  const next: SourcePullState = {
    ...current,
    ...patch,
    skills: { ...current.skills, ...(patch.skills ?? {}) },
  };
  const state: SourcesStateFile = {
    ...loaded.state,
    sources: { ...loaded.state.sources, [sourceId]: next },
  };
  await saveSourcesState(fs, path, state);
  return next;
}

/**
 * 写回多个技能的审阅基准。
 * 未被传入的技能保持原 reviewedCommit，保证「跳过」不会丢基准。
 */
export async function markSkillsReviewed(
  fs: FileSystem,
  path: string,
  sourceId: string,
  updates: Record<string, SourceSkillReviewState>,
  removed: string[] = [],
): Promise<SourcePullState> {
  const loaded = await loadSourcesState(fs, path);
  if (loaded.error) throw new Error(`${loaded.error}；已取消写入以保护原文件`);
  const current = loaded.state.sources[sourceId] ?? { confirmed: false, skills: {} };
  const skills = { ...current.skills, ...updates };
  for (const item of removed) delete skills[item];
  const next: SourcePullState = { ...current, skills, error: null };
  await saveSourcesState(fs, path, {
    ...loaded.state,
    sources: { ...loaded.state.sources, [sourceId]: next },
  });
  return next;
}

/** 移除源状态。 */
export async function removeSourceState(
  fs: FileSystem,
  path: string,
  sourceId: string,
): Promise<void> {
  const loaded = await loadSourcesState(fs, path);
  if (loaded.error) throw new Error(`${loaded.error}；已取消写入以保护原文件`);
  const sources = { ...loaded.state.sources };
  delete sources[sourceId];
  await saveSourcesState(fs, path, { ...loaded.state, sources });
}