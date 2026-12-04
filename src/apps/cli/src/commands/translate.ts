import { readFileSync, writeFileSync } from 'node:fs';
import {
  buildTranslationExport,
  loadIndex,
  loadTranslations,
  parseTranslationImport,
  upsertTranslations,
  type TranslationEntry,
} from '@manage-skills/core';
import { createNodeFs } from '../io/node-fs.js';
import { createPlatformEnv } from '../io/env.js';
import { indexPath, translationsPath } from '../io/paths.js';

export interface TranslateExportOptions {
  /** 导出文件；缺省输出到 stdout */
  out?: string;
}

/** 导出尚未翻译的技能清单（含原文与 hash），供批量翻译后回填。 */
export async function runTranslateExport(options: TranslateExportOptions): Promise<number> {
  const env = createPlatformEnv();
  const fs = createNodeFs();
  const loaded = await loadIndex(fs, indexPath(env.homedir));
  if (!loaded.index) {
    console.error('索引不存在，请先运行 manage-skills scan');
    return 1;
  }

  const translations = await loadTranslations(fs, translationsPath(env.homedir));
  if (translations.error) {
    console.error(translations.error);
    return 1;
  }
  const entries = translations.file?.entries ?? {};

  const payload = buildTranslationExport(loaded.index.skills, entries);
  const items = payload.skills;
  const json = `${JSON.stringify(payload, null, 2)}\n`;

  if (options.out) {
    writeFileSync(options.out, json, 'utf8');
    console.log(`已导出 ${items.length} 条待翻译技能 -> ${options.out}`);
  } else {
    process.stdout.write(json);
  }
  return 0;
}

/** 导入译文（JSON），按技能路径合并；未提供 hash 时用索引中的当前 hash 兜底。 */
export async function runTranslateImport(file: string): Promise<number> {
  const env = createPlatformEnv();
  const fs = createNodeFs();
  const path = translationsPath(env.homedir);

  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
  } catch (error) {
    console.error(`无法读取 ${file}：${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }

  let parsed: ReturnType<typeof parseTranslationImport>;
  try {
    parsed = parseTranslationImport(raw);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }

  const loaded = await loadIndex(fs, indexPath(env.homedir));
  const hashByPath = new Map(loaded.index?.skills.map((record) => [record.path, record.hash]) ?? []);

  const now = new Date().toISOString();
  const entries: Record<string, TranslationEntry> = {};
  for (const item of parsed) {
    const nameZh = item.nameZh?.trim();
    const descriptionZh = item.descriptionZh?.trim();
    if (!nameZh && !descriptionZh) continue;
    entries[item.path] = {
      sourceHash: item.sourceHash ?? hashByPath.get(item.path),
      nameZh: nameZh || undefined,
      descriptionZh: descriptionZh || undefined,
      updatedAt: now,
    };
  }

  if (Object.keys(entries).length === 0) {
    console.error('译文文件中没有可导入的条目');
    return 1;
  }

  try {
    const saved = await upsertTranslations(fs, path, entries);
    console.log(
      `已导入 ${Object.keys(entries).length} 条译文 -> ${path}（共 ${Object.keys(saved.entries).length} 条）`,
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
  return 0;
}