import { dirName, normalizePath } from '../utils/path.js';
import type { FileSystem, FileSystemReader } from '../utils/fs.js';
import type {
  EmbeddingConfig,
  ManageSkillsConfig,
  RemoteEmbeddingConfig,
  ScanRootConfig,
  SourceConfig,
  TargetRepoConfig,
} from '../types/index.js';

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

/** git 地址校验选项。 */
export interface GitUrlValidationOptions {
  /** 是否允许 file:// 协议；默认 true 兼容 CLI 本地仓库，桌面端传 false。 */
  allowFile?: boolean;
}

const MAX_GIT_URL_LENGTH = 2048;
const ALLOWED_GIT_PROTOCOLS = new Set(['https:', 'http:', 'ssh:', 'git:']);
const URL_WITH_AUTHORITY = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]+)/i;
const FILE_URL_PREFIX = /^file:\/\//i;

function hasUnsafeGitUrlChars(value: string): boolean {
  if (/[\s\\]/.test(value)) return true;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

/**
 * 远程 git 地址校验：
 * - 仅允许 https/http/ssh/git 协议、严格 `git@host:path` 形式；
 * - file:// 由 `options.allowFile` 控制（默认允许）；
 * - 拒绝空串、前导 `-`、空白/控制字符、反斜杠与未知协议。
 */
export function isValidGitUrl(
  value: string,
  options: GitUrlValidationOptions = {},
): boolean {
  if (typeof value !== 'string' || !value || value.length > MAX_GIT_URL_LENGTH) return false;
  if (value.startsWith('-')) return false;
  if (hasUnsafeGitUrlChars(value)) return false;

  if (value.startsWith('git@')) {
    const match = /^git@([^:/@]+):(.+)$/.exec(value);
    if (!match) return false;
    const host = match[1] ?? '';
    const path = match[2] ?? '';
    return Boolean(host && !host.startsWith('-') && path);
  }

  if (FILE_URL_PREFIX.test(value)) {
    if (options.allowFile === false) return false;
    try {
      const parsed = new URL(value);
      return Boolean(parsed.pathname && parsed.pathname !== '/');
    } catch {
      return false;
    }
  }

  // 非 file URL 必须带非空 authority，避免 https:///path 被 new URL 归一成 hostname=path。
  if (!URL_WITH_AUTHORITY.test(value)) return false;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  if (!ALLOWED_GIT_PROTOCOLS.has(parsed.protocol)) return false;
  if (!parsed.hostname || parsed.hostname.startsWith('-')) return false;
  return true;
}

/** git revision 校验：非空、不超过 128 字符、不以 `-` 开头且只含安全字符。 */
export function isSafeGitRevision(value: string): boolean {
  if (typeof value !== 'string' || !value || value.length > 128) return false;
  if (value.startsWith('-')) return false;
  return /^[A-Za-z0-9._/~^-]+$/.test(value);
}

function getScanRoots(config: ManageSkillsConfig): ScanRootConfig[] {
  const raw = Array.isArray(config.scanRoots) ? config.scanRoots : [];
  const roots: ScanRootConfig[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const path = typeof item.path === 'string' ? normalizePath(item.path.trim()) : '';
    if (!path || seen.has(path)) continue;
    seen.add(path);
    roots.push({
      path,
      ...(item.agent ? { agent: item.agent } : {}),
      ...(item.label ? { label: item.label } : {}),
    });
  }
  return roots;
}

export interface AddScanRootOptions {
  /** Windows 下按大小写不敏感去重 */
  caseInsensitive?: boolean;
}

function sameRoot(a: string, b: string, caseInsensitive: boolean): boolean {
  return caseInsensitive ? a.toLowerCase() === b.toLowerCase() : a === b;
}

/**
 * 追加一个共享扫描根（`config.json` 的 `scanRoots`），保留其它字段。
 * 路径按规范化形式去重；现有配置无法解析时抛错且不写入。
 */
export async function addScanRoot(
  fs: FileSystem,
  configPath: string,
  entry: ScanRootConfig,
  options: AddScanRootOptions = {},
): Promise<ScanRootConfig[]> {
  const loaded = await loadConfig(fs, configPath);
  if (loaded.error) throw new Error(`${loaded.error}；已取消写入以保护原文件`);
  const path = normalizePath(entry.path.trim());
  if (!path) throw new Error('扫描根路径不能为空');
  const current = getScanRoots(loaded.config);
  const exists = current.some((item) => sameRoot(item.path, path, options.caseInsensitive ?? false));
  const next = exists
    ? current
    : [
        ...current,
        {
          path,
          ...(entry.agent ? { agent: entry.agent } : {}),
          ...(entry.label ? { label: entry.label } : {}),
        },
      ];
  if (!exists) {
    const config: ManageSkillsConfig = { ...loaded.config, scanRoots: next };
    await fs.mkdirp(dirName(configPath));
    await fs.writeTextFileAtomic(configPath, `${JSON.stringify(config, null, 2)}\n`);
  }
  return next;
}

/** 从共享扫描根中移除目标路径；未命中时返回原列表且不写盘。 */
export async function removeScanRoot(
  fs: FileSystem,
  configPath: string,
  path: string,
  options: AddScanRootOptions = {},
): Promise<ScanRootConfig[]> {
  const loaded = await loadConfig(fs, configPath);
  if (loaded.error) throw new Error(`${loaded.error}；已取消写入以保护原文件`);
  const target = normalizePath(path.trim());
  const current = getScanRoots(loaded.config);
  const next = current.filter(
    (item) => !sameRoot(item.path, target, options.caseInsensitive ?? false),
  );
  if (next.length !== current.length) {
    const config: ManageSkillsConfig = { ...loaded.config, scanRoots: next };
    await fs.mkdirp(dirName(configPath));
    await fs.writeTextFileAtomic(configPath, `${JSON.stringify(config, null, 2)}\n`);
  }
  return next;
}

/**
 * 读取源仓库列表并做规范化：
 * - 过滤缺少 url 或 URL 非法的条目；
 * - 按 URL 去重（保留首个）；
 * - 缺省 enabled 为 true，非法 maxSkills 丢弃。
 */
export function getSourcesConfig(config: ManageSkillsConfig): SourceConfig[] {
  const raw = Array.isArray(config.sources) ? config.sources : [];
  const seen = new Set<string>();
  const sources: SourceConfig[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const url = typeof item.url === 'string' ? item.url.trim() : '';
    if (!url || !isValidGitUrl(url) || seen.has(url)) continue;
    seen.add(url);
    const source: SourceConfig = { url };
    if (typeof item.id === 'string' && item.id.trim()) source.id = item.id.trim();
    if (typeof item.label === 'string' && item.label.trim()) source.label = item.label.trim();
    if (typeof item.enabled === 'boolean') source.enabled = item.enabled;
    if (
      typeof item.maxSkills === 'number' &&
      Number.isInteger(item.maxSkills) &&
      item.maxSkills > 0
    ) {
      source.maxSkills = item.maxSkills;
    }
    sources.push(source);
  }
  return sources;
}

/** 读取目标仓库配置；缺失或 URL 非法时返回 null。 */
export function getTargetRepoConfig(config: ManageSkillsConfig): TargetRepoConfig | null {
  const raw = config.targetRepo;
  if (!raw || typeof raw !== 'object') return null;
  const url = typeof raw.url === 'string' ? raw.url.trim() : '';
  if (!url || !isValidGitUrl(url)) return null;
  const target: TargetRepoConfig = { url };
  if (typeof raw.localPath === 'string' && raw.localPath.trim()) {
    target.localPath = raw.localPath.trim();
  }
  return target;
}

/** 原子写回源仓库列表，保留 config.json 中的其它字段。 */
export async function updateSourcesConfig(
  fs: FileSystem,
  path: string,
  sources: SourceConfig[],
): Promise<SourceConfig[]> {
  const loaded = await loadConfig(fs, path);
  if (loaded.error) throw new Error(`${loaded.error}；已取消写入以保护原文件`);
  const config: ManageSkillsConfig = {
    ...loaded.config,
    sources: getSourcesConfig({ sources }),
  };
  await fs.mkdirp(dirName(path));
  await fs.writeTextFileAtomic(path, `${JSON.stringify(config, null, 2)}\n`);
  return getSourcesConfig(config);
}

/** 原子写回目标仓库配置；传 null 表示移除。 */
export async function updateTargetRepoConfig(
  fs: FileSystem,
  path: string,
  targetRepo: TargetRepoConfig | null,
): Promise<TargetRepoConfig | null> {
  const loaded = await loadConfig(fs, path);
  if (loaded.error) throw new Error(`${loaded.error}；已取消写入以保护原文件`);
  const config: ManageSkillsConfig = { ...loaded.config };
  if (targetRepo) {
    const normalized = getTargetRepoConfig({ targetRepo });
    if (!normalized) throw new Error(`目标仓库 URL 非法：${targetRepo.url}`);
    config.targetRepo = normalized;
  } else {
    delete config.targetRepo;
  }
  await fs.mkdirp(dirName(path));
  await fs.writeTextFileAtomic(path, `${JSON.stringify(config, null, 2)}\n`);
  return config.targetRepo ?? null;
}

export const DEFAULT_EMBEDDING_MODEL = 'bge-small-zh-v1.5';
export const DEFAULT_REMOTE_EMBEDDING_MODEL = 'text-embedding-v3';
export const DEFAULT_VECTOR_THRESHOLD = 0.92;
export const DEFAULT_VECTOR_TOP_K = 10;
export const DEFAULT_MAX_CANDIDATES = 20;
export const DEFAULT_EMBEDDING_BATCH = 16;

export interface NormalizedEmbeddingConfig {
  provider: 'local' | 'remote';
  local: { model: string; modelDir?: string };
  remote: {
    enabled: boolean;
    baseUrl: string;
    model: string;
    apiKeyRef?: string;
    /** 检测到 config.json 中存在明文 apiKey 并已忽略（界面据此提示改用凭据管理器） */
    plaintextApiKeyIgnored: boolean;
    headers?: Record<string, string>;
    sendBody: boolean;
    batchSize: number;
  };
  vectorThreshold: number;
  topK: number;
  maxCandidatesPerSkill: number;
  batchSize: number;
}

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function stringRecord(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const result: Record<string, string> = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === 'string') result[key] = item;
  }
  return Object.keys(result).length ? result : undefined;
}

/** 读取并规范化向量配置；缺省本机模型、远程关闭。 */
export function getEmbeddingConfig(config: ManageSkillsConfig): NormalizedEmbeddingConfig {
  const raw = config.embedding ?? {};
  const local = raw.local ?? {};
  const remote = isRecord(raw.remote) ? raw.remote : {};
  const provider = raw.provider === 'remote' ? 'remote' : 'local';
  return {
    provider,
    local: {
      model:
        typeof local.model === 'string' && local.model.trim()
          ? local.model.trim()
          : DEFAULT_EMBEDDING_MODEL,
      ...(typeof local.modelDir === 'string' && local.modelDir.trim()
        ? { modelDir: local.modelDir.trim() }
        : {}),
    },
    remote: {
      enabled: remote.enabled === true,
      baseUrl: typeof remote.baseUrl === 'string' ? remote.baseUrl.trim() : '',
      model:
        typeof remote.model === 'string' && remote.model.trim()
          ? remote.model.trim()
          : DEFAULT_REMOTE_EMBEDDING_MODEL,
      ...(typeof remote.apiKeyRef === 'string' && remote.apiKeyRef.trim()
        ? { apiKeyRef: remote.apiKeyRef.trim() }
        : {}),
      plaintextApiKeyIgnored:
        typeof remote.apiKey === 'string' && remote.apiKey.trim().length > 0,
      ...(stringRecord(remote.headers) ? { headers: stringRecord(remote.headers) } : {}),
      sendBody: remote.sendBody === true,
      batchSize: Math.round(clampNumber(remote.batchSize, DEFAULT_EMBEDDING_BATCH, 1, 128)),
    },
    vectorThreshold: clampNumber(raw.vectorThreshold, DEFAULT_VECTOR_THRESHOLD, 0.1, 1),
    topK: Math.round(clampNumber(raw.topK, DEFAULT_VECTOR_TOP_K, 1, 100)),
    maxCandidatesPerSkill: Math.round(
      clampNumber(raw.maxCandidatesPerSkill, DEFAULT_MAX_CANDIDATES, 1, 500),
    ),
    batchSize: Math.round(clampNumber(raw.batchSize, DEFAULT_EMBEDDING_BATCH, 1, 128)),
  };
}

/** 合并更新向量配置；缺少的字段保留原值。 */
export async function updateEmbeddingConfig(
  fs: FileSystem,
  path: string,
  patch: EmbeddingConfig,
): Promise<NormalizedEmbeddingConfig> {
  const loaded = await loadConfig(fs, path);
  if (loaded.error) throw new Error(`${loaded.error}；已取消写入以保护原文件`);
  const current = loaded.config.embedding ?? {};
  const next: EmbeddingConfig = {
    ...current,
    ...patch,
    ...(current.local || patch.local
      ? { local: { ...(current.local ?? {}), ...(patch.local ?? {}) } }
      : {}),
    ...(current.remote || patch.remote
      ? { remote: { ...(current.remote ?? {}), ...(patch.remote ?? {}) } }
      : {}),
  };
  const config: ManageSkillsConfig = { ...loaded.config, embedding: next };
  const normalized = getEmbeddingConfig(config);
  await fs.mkdirp(dirName(path));
  await fs.writeTextFileAtomic(path, `${JSON.stringify(config, null, 2)}\n`);
  return normalized;
}

export type { RemoteEmbeddingConfig };
