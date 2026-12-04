import { dirName } from '../utils/path.js';
import type { FileSystem, FileSystemReader } from '../utils/fs.js';

export const TRANSLATIONS_FILE_NAME = 'translations.json';
export const TRANSLATIONS_SCHEMA_VERSION = 1;

export interface TranslationEntry {
  /** 生成译文时的技能内容 hash；与记录不一致时视为过期 */
  sourceHash?: string;
  nameZh?: string;
  descriptionZh?: string;
  updatedAt: string;
}

export interface TranslationFile {
  schemaVersion: number;
  updatedAt: string;
  /** key = 技能 SKILL.md 的绝对路径 */
  entries: Record<string, TranslationEntry>;
}

export interface LoadTranslationsResult {
  file: TranslationFile | null;
  error?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 读取侧车译文；版本不认识时返回错误且不提供文件（调用方不得覆盖）。 */
export async function loadTranslations(
  fs: FileSystemReader,
  path: string,
): Promise<LoadTranslationsResult> {
  const stat = await fs.stat(path);
  if (!stat || !stat.isFile) return { file: null };

  try {
    const raw = await fs.readTextFile(path);
    const data: unknown = JSON.parse(raw);
    if (!isRecord(data)) return { file: null, error: '翻译文件格式不正确' };
    if (data['schemaVersion'] !== TRANSLATIONS_SCHEMA_VERSION) {
      return { file: null, error: `不支持的翻译文件版本：${String(data['schemaVersion'])}` };
    }
    if (!isRecord(data['entries'])) return { file: null, error: '翻译文件缺少 entries 对象' };

    const entries: Record<string, TranslationEntry> = {};
    for (const [key, value] of Object.entries(data['entries'])) {
      if (!isRecord(value)) continue;
      entries[key] = {
        sourceHash: typeof value['sourceHash'] === 'string' ? value['sourceHash'] : undefined,
        nameZh: typeof value['nameZh'] === 'string' ? value['nameZh'] : undefined,
        descriptionZh:
          typeof value['descriptionZh'] === 'string' ? value['descriptionZh'] : undefined,
        updatedAt: typeof value['updatedAt'] === 'string' ? value['updatedAt'] : '',
      };
    }

    return {
      file: {
        schemaVersion: TRANSLATIONS_SCHEMA_VERSION,
        updatedAt: typeof data['updatedAt'] === 'string' ? data['updatedAt'] : '',
        entries,
      },
    };
  } catch (error) {
    return {
      file: null,
      error: `翻译文件读取失败：${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

/** 原子写入译文文件。 */
export async function saveTranslations(
  fs: FileSystem,
  path: string,
  file: TranslationFile,
): Promise<void> {
  if (file.schemaVersion !== TRANSLATIONS_SCHEMA_VERSION) {
    throw new Error(`拒绝写入不支持的翻译文件版本：${file.schemaVersion}`);
  }
  await fs.mkdirp(dirName(path));
  await fs.writeTextFileAtomic(path, `${JSON.stringify(file, null, 2)}\n`);
}

/** 合并写入译文；已有条目未出现在 entries 中时保留。 */
export async function upsertTranslations(
  fs: FileSystem,
  path: string,
  entries: Record<string, TranslationEntry>,
  now: Date = new Date(),
): Promise<TranslationFile> {
  const loaded = await loadTranslations(fs, path);
  if (loaded.error) {
    throw new Error(`${loaded.error}；已取消写入以保护原翻译文件`);
  }
  const merged: Record<string, TranslationEntry> = { ...(loaded.file?.entries ?? {}) };
  for (const [key, entry] of Object.entries(entries)) {
    merged[key] = { ...entry, updatedAt: entry.updatedAt || now.toISOString() };
  }
  const file: TranslationFile = {
    schemaVersion: TRANSLATIONS_SCHEMA_VERSION,
    updatedAt: now.toISOString(),
    entries: merged,
  };
  await saveTranslations(fs, path, file);
  return file;
}

/** 取适用于当前记录的译文；未记录 sourceHash 或 hash 一致时才生效。 */
export function translationFor(
  entries: Record<string, TranslationEntry>,
  record: { path: string; hash: string },
): TranslationEntry | undefined {
  const entry = entries[record.path];
  if (!entry) return undefined;
  if (entry.sourceHash && record.hash && entry.sourceHash !== record.hash) return undefined;
  return entry;
}