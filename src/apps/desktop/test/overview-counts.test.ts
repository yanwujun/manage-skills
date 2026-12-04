import { describe, expect, it } from 'vitest';
import type { ReadOnlyResource, SkillRecord } from '@manage-skills/core';
import { buildOverviewCounts } from '../src/features/overview/counts';

function skill(overrides: Partial<SkillRecord>): SkillRecord {
  return {
    id: 'claude-code:demo/SKILL.md',
    instanceId: 'claude-code:global',
    agent: 'claude-code',
    root: 'C:/home/.claude/skills',
    path: 'C:/home/.claude/skills/demo/SKILL.md',
    relativePath: 'demo/SKILL.md',
    hash: 'hash',
    size: 100,
    mtimeMs: 1000,
    frontmatter: { name: 'demo' },
    status: 'ok',
    ...overrides,
  };
}

describe('概览计数', () => {
  it('统计资源、状态与同名冲突，且不改动入参', () => {
    const skills = [
      skill({ path: 'a', hash: 'h1', frontmatter: { name: 'same' } }),
      skill({ path: 'b', hash: 'h2', frontmatter: { name: 'same' } }),
      skill({ path: 'c', status: 'invalid', stale: true, unreviewed: true }),
    ];
    const resources: ReadOnlyResource[] = [
      { kind: 'commands', name: 'c1', path: 'p1', agent: 'claude-code', size: 1, mtimeMs: 1 },
      { kind: 'commands', name: 'c2', path: 'p2', agent: 'claude-code', size: 1, mtimeMs: 1 },
      { kind: 'memory', name: 'm1', path: 'p3', agent: 'claude-code', size: 1, mtimeMs: 1 },
    ];

    const counts = buildOverviewCounts(skills, resources, 4);

    expect(counts.skills).toBe(3);
    expect(counts.invalid).toBe(1);
    expect(counts.stale).toBe(1);
    expect(counts.unreviewed).toBe(1);
    expect(counts.conflicts).toBe(1);
    expect(counts.queue).toBe(4);
    expect(counts.resources.commands).toBe(2);
    expect(counts.resources.memory).toBe(1);
    expect(counts.resources.mcp).toBe(0);
  });
});