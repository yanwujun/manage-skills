import { describe, expect, it } from 'vitest';
import {
  TRANSLATIONS_SCHEMA_VERSION,
  buildTranslationExport,
  collectPendingTranslations,
  loadTranslations,
  normalizePath,
  parseTranslationImport,
  translationFor,
  upsertTranslations,
  type SkillRecord,
} from '../src/index.js';
import { createMemoryFs } from './helpers/memory-fs.js';

const TRANSLATIONS_PATH = 'C:/Users/test/.manage-skills/translations.json';
const SKILL_PATH = 'C:/Users/test/.claude/skills/demo/SKILL.md';

function record(path: string, description: string, hash = 'h1'): SkillRecord {
  return {
    id: `inst:${path}`,
    instanceId: 'inst',
    agent: 'claude-code',
    root: 'C:/Users/test/.claude',
    path,
    relativePath: 'demo/SKILL.md',
    hash,
    size: 10,
    mtimeMs: 0,
    frontmatter: { name: 'Demo Skill', description },
    status: 'ok',
  };
}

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

describe('译文导出与导入', () => {
  it('只导出有英文描述且无有效译文的技能', () => {
    const translated = record('a', 'Translated skill');
    const stale = record('b', 'Stale skill');
    const pending = record('c', 'Needs translation');
    const chinese = record('d', '已有中文描述');
    const empty = record('e', '   ');

    const entries = {
      a: { sourceHash: 'h1', descriptionZh: '已翻译' },
      b: { sourceHash: 'old', descriptionZh: '过期译文' },
    };

    expect(
      collectPendingTranslations([translated, stale, pending, chinese, empty], entries),
    ).toEqual([
      { path: 'b', hash: 'h1', name: 'Demo Skill', description: 'Stale skill' },
      { path: 'c', hash: 'h1', name: 'Demo Skill', description: 'Needs translation' },
    ]);

    const exported = buildTranslationExport([pending], {}, new Date('2026-01-02T03:04:05Z'));
    expect(exported.generatedAt).toBe('2026-01-02T03:04:05.000Z');
    expect(exported.skills).toHaveLength(1);
  });

  it('stale 记录不进入待翻译清单', () => {
    const active = record('active', 'Needs translation');
    const gone = { ...record('gone', 'Gone skill'), stale: true };
    expect(collectPendingTranslations([active, gone], {})).toEqual([
      { path: 'active', hash: 'h1', name: 'Demo Skill', description: 'Needs translation' },
    ]);
  });

  it('支持 skills / entries / 顶层数组三种导入格式', () => {
    expect(
      parseTranslationImport(
        JSON.stringify({ skills: [{ path: 'a', hash: 'h', nameZh: '甲', descriptionZh: '描述' }] }),
      ),
    ).toEqual([{ path: 'a', sourceHash: 'h', nameZh: '甲', descriptionZh: '描述' }]);

    expect(
      parseTranslationImport(
        JSON.stringify({ entries: { b: { nameZh: '乙', sourceHash: 'h2' } } }),
      ),
    ).toEqual([{ path: 'b', sourceHash: 'h2', nameZh: '乙', descriptionZh: undefined }]);

    expect(parseTranslationImport(JSON.stringify([{ path: 'c', descriptionZh: '丙' }]))).toEqual([
      { path: 'c', sourceHash: undefined, nameZh: undefined, descriptionZh: '丙' },
    ]);

    const bom = String.fromCharCode(0xfeff);
    expect(
      parseTranslationImport(`${bom}${JSON.stringify([{ path: 'd', nameZh: '丁' }])}`),
    ).toEqual([{ path: 'd', sourceHash: undefined, nameZh: '丁', descriptionZh: undefined }]);
  });

  it('格式错误或无法识别时抛出明确错误', () => {
    expect(() => parseTranslationImport('{oops')).toThrow('译文 JSON 解析失败');
    expect(() => parseTranslationImport(JSON.stringify({ foo: [] }))).toThrow('译文格式不支持');
  });
});