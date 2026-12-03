import { describe, expect, it } from 'vitest';
import type { SkillRecord } from '@manage-skills/core';
import { filterSkills } from '../src/features/catalog/SkillList';

function record(overrides: Partial<SkillRecord>): SkillRecord {
  return {
    id: 'x',
    instanceId: 'x',
    agent: 'claude-code',
    root: '/root',
    path: '/root/x/SKILL.md',
    relativePath: 'x/SKILL.md',
    hash: 'h',
    size: 1,
    mtimeMs: 1,
    frontmatter: { name: 'alpha', description: 'alpha desc' },
    status: 'ok',
    ...overrides,
  };
}

const filters = (overrides: Partial<{ source: string; state: string; tags: string[] }> = {}) => ({
  source: '',
  state: '',
  tags: [],
  ...overrides,
});

describe('技能列表来源筛选', () => {
  const local = record({ id: 'local', agent: 'cursor' });
  const fromRepo = record({
    id: 'source:src-a:alpha',
    path: '/cache/sources/src-a/alpha/SKILL.md',
    relativePath: 'alpha/SKILL.md',
    origin: 'source',
    sourceId: 'src-a',
    sourceUrl: 'https://github.com/a/skills.git',
    sourceLabel: 'A 仓库',
  });

  it('按 Agent 筛选', () => {
    expect(filterSkills([local, fromRepo], '', filters({ source: 'cursor' }))).toEqual([local]);
  });

  it('按源仓库筛选', () => {
    const result = filterSkills([local, fromRepo], '', filters({ source: 'repo:src-a' }));
    expect(result).toEqual([fromRepo]);
    expect(result[0]?.sourceLabel).toBe('A 仓库');
  });

  it('未审标记不改变筛选结果', () => {
    const unreviewed = { ...fromRepo, unreviewed: true };
    expect(filterSkills([unreviewed], '', filters({ source: 'repo:src-a' }))).toHaveLength(1);
  });
});