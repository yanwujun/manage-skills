import { describe, expect, it } from 'vitest';
import {
  INDEX_SCHEMA_VERSION,
  refreshIndex,
  type ManageSkillsIndex,
  type SkillRecord,
} from '../src/index.js';
import { createMemoryFs } from './helpers/memory-fs.js';

const INDEX = '/home/dev/.manage-skills/index.json';
const A = '/home/dev/.claude/skills/a/SKILL.md';
const B = '/home/dev/.claude/skills/b/SKILL.md';

function record(path: string, hash: string): SkillRecord {
  return {
    id: `claude:${path}`,
    instanceId: 'claude',
    agent: 'claude-code',
    root: '/home/dev/.claude/skills',
    path,
    relativePath: path.replace('/home/dev/.claude/skills/', ''),
    hash,
    size: 10,
    mtimeMs: 1,
    frontmatter: { name: path.split('/').at(-2) },
    status: 'ok',
  };
}

function previousIndex(): ManageSkillsIndex {
  return {
    schemaVersion: INDEX_SCHEMA_VERSION,
    generatedAt: '2026-11-01T00:00:00.000Z',
    skills: [
      { ...record(A, 'old-a'), tagState: { added: ['manual'], removed: ['frontmatter-tag'] } },
      record(B, 'old-b'),
    ],
  };
}

describe('扫描刷新保留索引元数据', () => {
  it('刷新后保留手工标签增量，并把已消失的技能标记为 stale', async () => {
    const memory = createMemoryFs({ [INDEX]: JSON.stringify(previousIndex()) });

    const next = await refreshIndex(memory.fs, INDEX, [record(A, 'new-a')], new Date('2026-11-26T00:00:00Z'));

    const a = next.skills.find((item) => item.path === A);
    const b = next.skills.find((item) => item.path === B);
    expect(a?.hash).toBe('new-a');
    expect(a?.tagState).toEqual({ added: ['manual'], removed: ['frontmatter-tag'] });
    expect(a?.stale).toBe(false);
    expect(b?.stale).toBe(true);
    expect(next.generatedAt).toBe('2026-11-26T00:00:00.000Z');

    const saved = JSON.parse(memory.files.get(INDEX) ?? '{}') as ManageSkillsIndex;
    expect(saved.skills.find((item) => item.path === A)?.tagState?.added).toEqual(['manual']);
  });

  it('首次扫描（无旧索引）直接写入扫描结果', async () => {
    const memory = createMemoryFs({});
    const next = await refreshIndex(memory.fs, INDEX, [record(A, 'h')]);
    expect(next.skills).toHaveLength(1);
    expect(memory.writes).toHaveLength(1);
  });

  it('旧索引损坏时拒绝刷新且不覆盖原文件', async () => {
    const memory = createMemoryFs({ [INDEX]: '{not json' });
    await expect(refreshIndex(memory.fs, INDEX, [record(A, 'h')])).rejects.toThrow('已取消写入');
    expect(memory.writes).toHaveLength(0);
    expect(memory.files.get(INDEX)).toBe('{not json');
  });
});
