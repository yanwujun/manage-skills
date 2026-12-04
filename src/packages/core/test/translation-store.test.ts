import { describe, expect, it } from 'vitest';
import {
  TRANSLATIONS_SCHEMA_VERSION,
  loadTranslations,
  normalizePath,
  translationFor,
  upsertTranslations,
} from '../src/index.js';
import { createMemoryFs } from './helpers/memory-fs.js';

const TRANSLATIONS_PATH = 'C:/Users/test/.manage-skills/translations.json';
const SKILL_PATH = 'C:/Users/test/.claude/skills/demo/SKILL.md';

describe('translation-store', () => {
  it('upsert 写入并保留已有条目', async () => {
    const { fs, files } = createMemoryFs();

    await upsertTranslations(fs, TRANSLATIONS_PATH, {
      [SKILL_PATH]: { sourceHash: 'h1', descriptionZh: '演示技能' },
    });
    await upsertTranslations(fs, TRANSLATIONS_PATH, {
      'C:/Users/test/.claude/skills/other/SKILL.md': {
        sourceHash: 'h2',
        nameZh: '另一个技能',
      },
    });

    const loaded = await loadTranslations(fs, TRANSLATIONS_PATH);
    expect(loaded.error).toBeUndefined();
    expect(loaded.file?.schemaVersion).toBe(TRANSLATIONS_SCHEMA_VERSION);
    expect(loaded.file?.entries[SKILL_PATH]?.descriptionZh).toBe('演示技能');
    expect(
      loaded.file?.entries['C:/Users/test/.claude/skills/other/SKILL.md']?.nameZh,
    ).toBe('另一个技能');
    expect(files.get(normalizePath(TRANSLATIONS_PATH))).toContain('演示技能');
  });

  it('不支持的版本返回错误且不覆盖', async () => {
    const { fs } = createMemoryFs({
      [TRANSLATIONS_PATH]: JSON.stringify({ schemaVersion: 99, entries: {} }),
    });

    const loaded = await loadTranslations(fs, TRANSLATIONS_PATH);
    expect(loaded.file).toBeNull();
    expect(loaded.error).toContain('不支持的翻译文件版本');

    await expect(
      upsertTranslations(fs, TRANSLATIONS_PATH, {
        [SKILL_PATH]: { descriptionZh: 'x' },
      }),
    ).rejects.toThrow('已取消写入以保护原翻译文件');
  });

  it('translationFor 按 hash 判定译文是否过期', async () => {
    const { fs } = createMemoryFs();
    await upsertTranslations(fs, TRANSLATIONS_PATH, {
      [SKILL_PATH]: { sourceHash: 'h1', descriptionZh: '翻译' },
    });
    const loaded = await loadTranslations(fs, TRANSLATIONS_PATH);
    const entries = loaded.file?.entries ?? {};

    expect(translationFor(entries, { path: SKILL_PATH, hash: 'h1' })?.descriptionZh).toBe('翻译');
    expect(translationFor(entries, { path: SKILL_PATH, hash: 'h2' })).toBeUndefined();
    expect(translationFor(entries, { path: 'nope', hash: 'h1' })).toBeUndefined();
  });

  it('未记录 sourceHash 的手工译文始终生效', async () => {
    const { fs } = createMemoryFs();
    await upsertTranslations(fs, TRANSLATIONS_PATH, {
      [SKILL_PATH]: { nameZh: '演示' },
    });
    const loaded = await loadTranslations(fs, TRANSLATIONS_PATH);
    const entries = loaded.file?.entries ?? {};
    expect(translationFor(entries, { path: SKILL_PATH, hash: 'anything' })?.nameZh).toBe('演示');
  });
});