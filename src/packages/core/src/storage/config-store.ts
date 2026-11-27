import { dirName } from '../utils/path.js';
import type { FileSystem, FileSystemReader } from '../utils/fs.js';
import type { ManageSkillsConfig } from '../types/index.js';

/** 默认展示阈值（与 computeSimilarity 保持一致）。 */
export const DEFAULT_SHOW_THRESHOLD = 0.6;

export interface SimilarityPrefs {
  ignoredPairs: string[];
  showThreshold: number;
}

export interface LoadConfigResult {
  config: ManageSkillsConfig;
  /** 文件存在但无法解析时给出错误；此时调用方不得覆盖原文件 */
  error?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 读取 `~/.manage-skills/config.json`。
 * - 文件不存在：返回空配置且无错误；
 * - 文件存在但不是合法 JSON 对象：返回空配置并附带 error，写入方必须拒绝覆盖。
 */
export async function loadConfig(fs: FileSystemReader, path: string): Promise<LoadConfigResult> {
  const stat = await fs.stat(path);
  if (!stat || !stat.isFile) return { config: {} };
  try {
    const data: unknown = JSON.parse(await fs.readTextFile(path));
    if (!isRecord(data)) return { config: {}, error: 'config.json 顶层必须是对象' };
    return { config: data as ManageSkillsConfig };
  } catch (error) {
    return {
      config: {},
      error: `config.json 解析失败：${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

function clampThreshold(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_SHOW_THRESHOLD;
  return Math.min(1, Math.max(0.1, Number(value.toFixed(2))));
}

/** 从配置中取出相似度偏好，并做规范化（去重、过滤非字符串、阈值夹取）。 */
export function getSimilarityPrefs(config: ManageSkillsConfig): SimilarityPrefs {
  const raw = config.similarity ?? {};
  const ignoredPairs = [
    ...new Set(
      (Array.isArray(raw.ignoredPairs) ? raw.ignoredPairs : []).filter(
        (item): item is string => typeof item === 'string' && item.length > 0,
      ),
    ),
  ].sort();
  return {
    ignoredPairs,
    showThreshold: clampThreshold(raw.showThreshold),
  };
}

/**
 * 更新相似度偏好：读取现有配置 → 合并 patch → 原子写回。
 * 保留 config.json 中的其它字段（scanRoots、exclude、evalRunner 等）。
 * 若现有文件无法解析，抛错且不写入，避免覆盖用户手工配置。
 */
export async function updateSimilarityPrefs(
  fs: FileSystem,
  path: string,
  patch: Partial<SimilarityPrefs>,
): Promise<SimilarityPrefs> {
  const loaded = await loadConfig(fs, path);
  if (loaded.error) throw new Error(`${loaded.error}；已取消写入以保护原文件`);

  const current = getSimilarityPrefs(loaded.config);
  const next: SimilarityPrefs = {
    ignoredPairs: patch.ignoredPairs ?? current.ignoredPairs,
    showThreshold: patch.showThreshold ?? current.showThreshold,
  };
  const normalized = getSimilarityPrefs({ similarity: next });

  const config: ManageSkillsConfig = {
    ...loaded.config,
    similarity: normalized,
  };
  await fs.mkdirp(dirName(path));
  await fs.writeTextFileAtomic(path, `${JSON.stringify(config, null, 2)}\n`);
  return normalized;
}
