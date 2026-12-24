import { describe, expect, it } from 'vitest';
import {
  INDEX_SCHEMA_VERSION,
  loadIndex,
  mergeScan,
  pruneStaleRecords,
  saveIndex,
  type ManageSkillsIndex,
  type SkillRecord,
} from '../src/index.js';
import { createMemoryFs } from './helpers/memory-fs.js';

const INDEX_PATH = '/home/dev/.manage-skills/index.json';

function record(overrides: Partial<SkillRecord> = {}): SkillRecord {
  return {
    id: 'claude:skills/foo/SKILL.md',
    instanceId: 'claude',
    agent: 'claude-code',
    root: '/home/dev/.claude/skills',
    path: '/home/dev/.claude/skills/foo/SKILL.md',
    relativePath: 'foo/SKILL.md',
    hash: 'abc',
    size: 10,
    mtimeMs: 1000,
    frontmatter: { name: 'foo' },
    status: 'ok',
    ...overrides,
  };
}

describe('index store', () => {
  it('保存后可完整读回', async () => {
    const memory = createMemoryFs();
    const index: ManageSkillsIndex = {
      schemaVersion: INDEX_SCHEMA_VERSION,
      generatedAt: '2026-11-25T00:00:00.000Z',
      skills: [record()],
    };
    await saveIndex(memory.fs, INDEX_PATH, index);

    const loaded = await loadIndex(memory.fs, INDEX_PATH);
    expect(loaded.error).toBeUndefined();
    expect(loaded.index?.schemaVersion).toBe(index.schemaVersion);
    expect(loaded.index?.generatedAt).toBe(index.generatedAt);
    expect(loaded.index?.skills).toHaveLength(index.skills.length);
    expect(loaded.index?.skills[0]).toMatchObject(index.skills[0]!);
  });

  it('索引不存在时返回 null 且无错误', async () => {
    const memory = createMemoryFs();
    const loaded = await loadIndex(memory.fs, INDEX_PATH);
    expect(loaded.index).toBeNull();
    expect(loaded.error).toBeUndefined();
  });

  it('未知版本拒绝覆盖并返回错误', async () => {
    const memory = createMemoryFs({
      [INDEX_PATH]: JSON.stringify({ schemaVersion: 99, skills: [] }),
    });
    const loaded = await loadIndex(memory.fs, INDEX_PATH);
    expect(loaded.index).toBeNull();
    expect(loaded.error).toContain('不支持的索引版本');
    expect(memory.writes).toHaveLength(0);
  });

  it('saveIndex 拒绝写入错误版本', async () => {
    const memory = createMemoryFs();
    await expect(
      saveIndex(memory.fs, INDEX_PATH, {
        schemaVersion: 99,
        generatedAt: '',
        skills: [],
      }),
    ).rejects.toThrow('拒绝写入不支持的索引版本');
  });

  it('损坏的 JSON 返回错误而非抛异常', async () => {
    const memory = createMemoryFs({ [INDEX_PATH]: '{not json' });
    const loaded = await loadIndex(memory.fs, INDEX_PATH);
    expect(loaded.index).toBeNull();
    expect(loaded.error).toContain('索引读取失败');
  });

  it('v1 索引可加载并补齐 tagState', async () => {
    const legacy = {
      schemaVersion: 1,
      generatedAt: '2026-11-01T00:00:00.000Z',
      skills: [record()],
    };
    const memory = createMemoryFs({ [INDEX_PATH]: JSON.stringify(legacy) });
    const loaded = await loadIndex(memory.fs, INDEX_PATH);

    expect(loaded.error).toBeUndefined();
    expect(loaded.index?.schemaVersion).toBe(INDEX_SCHEMA_VERSION);
    expect(loaded.index?.skills[0]?.hash).toBe('abc');
    expect(loaded.index?.skills[0]?.tagState).toEqual({ added: [], removed: [] });
  });
});

describe('pruneStaleRecords', () => {
  it('移除 stale 记录并写回索引', async () => {
    const memory = createMemoryFs();
    const index: ManageSkillsIndex = {
      schemaVersion: INDEX_SCHEMA_VERSION,
      generatedAt: '2026-01-01T00:00:00.000Z',
      skills: [record(), record({ path: '/gone/SKILL.md', relativePath: 'gone/SKILL.md', stale: true })],
    };
    await saveIndex(memory.fs, INDEX_PATH, index);

    const result = await pruneStaleRecords(memory.fs, INDEX_PATH, new Date('2026-02-01T00:00:00Z'));
    expect(result.removed).toBe(1);
    expect(result.index.skills.map((item) => item.path)).toEqual([
      '/home/dev/.claude/skills/foo/SKILL.md',
    ]);
    const loaded = await loadIndex(memory.fs, INDEX_PATH);
    expect(loaded.index?.skills).toHaveLength(1);
    expect(loaded.index?.generatedAt).toBe('2026-02-01T00:00:00.000Z');
  });

  it('没有 stale 记录时不重写索引', async () => {
    const memory = createMemoryFs();
    await saveIndex(memory.fs, INDEX_PATH, {
      schemaVersion: INDEX_SCHEMA_VERSION,
      generatedAt: '2026-01-01T00:00:00.000Z',
      skills: [record()],
    });
    memory.writes.length = 0;

    const result = await pruneStaleRecords(memory.fs, INDEX_PATH);
    expect(result.removed).toBe(0);
    expect(memory.writes).toEqual([]);
  });

  it('索引损坏时拒绝写入保护原索引', async () => {
    const memory = createMemoryFs({ [INDEX_PATH]: '{broken' });
    await expect(pruneStaleRecords(memory.fs, INDEX_PATH)).rejects.toThrow('已取消写入以保护原索引');
    expect(memory.writes).toEqual([]);
  });
});

describe('mergeScan', () => {
  it('新记录覆盖同路径旧记录并保留手工字段', () => {
    const previous: ManageSkillsIndex = {
      schemaVersion: INDEX_SCHEMA_VERSION,
      generatedAt: '',
      skills: [{ ...record(), tagState: { added: ['manual'], removed: [] } }],
    };
    const next = record({ hash: 'def' });
    const merged = mergeScan(previous, [next]);

    expect(merged.skills).toHaveLength(1);
    expect(merged.skills[0]?.hash).toBe('def');
    expect(merged.skills[0]?.tagState).toEqual({ added: ['manual'], removed: [] });
    expect(merged.skills[0]?.stale).toBe(false);
  });

  it('源文件消失的旧条目标记 stale 并保留', () => {
    const previous: ManageSkillsIndex = {
      schemaVersion: INDEX_SCHEMA_VERSION,
      generatedAt: '',
      skills: [record({ path: '/gone/SKILL.md', relativePath: 'gone/SKILL.md' })],
    };
    const merged = mergeScan(previous, []);
    expect(merged.skills).toHaveLength(1);
    expect(merged.skills[0]?.stale).toBe(true);
  });

  it('结果按路径稳定排序', () => {
    const a = record({ path: '/b/SKILL.md', relativePath: 'b/SKILL.md' });
    const b = record({ path: '/a/SKILL.md', relativePath: 'a/SKILL.md' });
    const merged = mergeScan(null, [a, b]);
    expect(merged.skills.map((item) => item.path)).toEqual(['/a/SKILL.md', '/b/SKILL.md']);
  });

  it('本次扫描未携带的生成物/链接/错误标记被清除', () => {
    const previous: ManageSkillsIndex = {
      schemaVersion: INDEX_SCHEMA_VERSION,
      generatedAt: '',
      skills: [
        record({
          path: '/a/magpie-skills/SKILL.md',
          relativePath: 'magpie-skills/SKILL.md',
          generated: 'magpie-router',
          link: 'symlink',
          linkTarget: '/hub/magpie-skills/SKILL.md',
          error: '旧错误',
          errorKind: 'read-failed',
        }),
      ],
    };
    const next = record({
      path: '/a/magpie-skills/SKILL.md',
      relativePath: 'magpie-skills/SKILL.md',
      hash: 'new',
    });
    const merged = mergeScan(previous, [next]);

    expect(merged.skills[0]?.generated).toBeUndefined();
    expect(merged.skills[0]?.link).toBeUndefined();
    expect(merged.skills[0]?.linkTarget).toBeUndefined();
    expect(merged.skills[0]?.error).toBeUndefined();
    expect(merged.skills[0]?.hash).toBe('new');
  });
});