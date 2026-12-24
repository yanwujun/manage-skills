import { dirName } from '../utils/path.js';
import { isActiveRecord } from '../core/records.js';
import type { FileSystem, FileSystemReader } from '../utils/fs.js';
import type { SkillRecord } from '../types/index.js';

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

export interface PendingTranslationItem {
  path: string;
  hash: string;
  name: string;
  description: string;
}

export interface TranslationExportFile {
  generatedAt: string;
  skills: PendingTranslationItem[];
}

/** 描述里已有中文的技能不需要再翻译。 */
const CJK = /[一-鿿]/;

/** 导出待翻译清单：有描述、描述不含中文、且尚无有效中文描述。 */
export function collectPendingTranslations(
  records: SkillRecord[],
  entries: Record<string, TranslationEntry>,
): PendingTranslationItem[] {
  return records
    .filter(isActiveRecord)
    .filter((record) => (record.frontmatter.description ?? '').trim().length > 0)
    .filter((record) => !CJK.test(record.frontmatter.description ?? ''))
    .filter((record) => !translationFor(entries, record)?.descriptionZh)
    .map((record) => ({
      path: record.path,
      hash: record.hash,
      name: record.frontmatter.name ?? record.relativePath,
      description: record.frontmatter.description ?? '',
    }));
}

/** 生成 `translate export` 的完整文件内容。 */
export function buildTranslationExport(
  records: SkillRecord[],
  entries: Record<string, TranslationEntry>,
  now: Date = new Date(),
): TranslationExportFile {
  return {
    generatedAt: now.toISOString(),
    skills: collectPendingTranslations(records, entries),
  };
}

export interface ParsedTranslationEntry {
  path: string;
  nameZh?: string;
  descriptionZh?: string;
  sourceHash?: string;
}

/**
 * 解析导入文件，支持三种格式：
 * `{ skills: [...] }`、`{ entries: { 路径: {...} } }`、顶层数组。
 */
export function parseTranslationImport(raw: string): ParsedTranslationEntry[] {
  // 部分 Windows 编辑器会写入 UTF-8 BOM，JSON.parse 不接受
  const text = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw new Error(`译文 JSON 解析失败：${error instanceof Error ? error.message : String(error)}`);
  }

  const list: unknown[] = Array.isArray(data)
    ? data
    : isRecord(data) && Array.isArray(data['skills'])
      ? data['skills']
      : [];

  if (list.length > 0) {
    return list.flatMap((item) => {
      if (!isRecord(item) || typeof item['path'] !== 'string') return [];
      return [
        {
          path: item['path'],
          nameZh: typeof item['nameZh'] === 'string' ? item['nameZh'] : undefined,
          descriptionZh:
            typeof item['descriptionZh'] === 'string' ? item['descriptionZh'] : undefined,
          sourceHash: typeof item['hash'] === 'string' ? item['hash'] : undefined,
        },
      ];
    });
  }

  if (isRecord(data) && isRecord(data['entries'])) {
    return Object.entries(data['entries']).flatMap(([path, value]) => {
      if (!isRecord(value)) return [];
      return [
        {
          path,
          nameZh: typeof value['nameZh'] === 'string' ? value['nameZh'] : undefined,
          descriptionZh:
            typeof value['descriptionZh'] === 'string' ? value['descriptionZh'] : undefined,
          sourceHash: typeof value['sourceHash'] === 'string' ? value['sourceHash'] : undefined,
        },
      ];
    });
  }

  throw new Error(
    '译文格式不支持：需要 { skills: [...] }、{ entries: { 路径: {...} } } 或顶层数组',
  );
}