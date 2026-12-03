import { describe, expect, it } from 'vitest';
import { compareAgents, type AgentId, type SkillRecord } from '../src/index.js';

function record(overrides: Partial<SkillRecord> = {}): SkillRecord {
  return {
    id: 'claude:foo/SKILL.md',
    instanceId: 'claude:global',
    agent: 'claude-code',
    root: '/home/dev/.claude/skills',
    path: '/home/dev/.claude/skills/foo/SKILL.md',
    relativePath: 'foo/SKILL.md',
    hash: 'h1',
    size: 10,
    mtimeMs: 1000,
    frontmatter: { name: 'foo' },
    status: 'ok',
    ...overrides,
  };
}

const cursor: AgentId = 'cursor';

describe('跨 Agent 清单对照', () => {
  it('分别识别仅左侧、仅右侧与共有', () => {
    const result = compareAgents(
      [
        record({ path: '/c/foo/SKILL.md', frontmatter: { name: 'foo' } }),
        record({ path: '/c/only-left/SKILL.md', frontmatter: { name: 'only-left' } }),
        record({
          path: '/x/bar/SKILL.md',
          agent: cursor,
          instanceId: 'cursor:global',
          frontmatter: { name: 'bar' },
          hash: 'h2',
        }),
        record({
          path: '/x/foo/SKILL.md',
          agent: cursor,
          instanceId: 'cursor:global',
          frontmatter: { name: 'foo' },
          hash: 'h1',
        }),
      ],
      'claude-code',
      cursor,
    );
    expect(result.onlyLeft.map((item) => item.frontmatter.name)).toEqual(['only-left']);
    expect(result.onlyRight.map((item) => item.frontmatter.name)).toEqual(['bar']);
    expect(result.common).toHaveLength(1);
    expect(result.common[0]).toMatchObject({ name: 'foo', sameContent: true });
  });

  it('同名不同 hash 标记为内容不同', () => {
    const result = compareAgents(
      [
        record({ path: '/c/foo/SKILL.md', hash: 'h1' }),
        record({
          path: '/x/foo/SKILL.md',
          agent: cursor,
          instanceId: 'cursor:global',
          hash: 'h2',
        }),
      ],
      'claude-code',
      cursor,
    );
    expect(result.common[0]?.sameContent).toBe(false);
  });

  it('单侧为空时另一侧全部进入仅单侧', () => {
    const result = compareAgents([record()], 'claude-code', cursor);
    expect(result.onlyLeft).toHaveLength(1);
    expect(result.onlyRight).toHaveLength(0);
    expect(result.common).toHaveLength(0);

    const rightOnly = compareAgents(
      [record({ agent: cursor, instanceId: 'cursor:global' })],
      'claude-code',
      cursor,
    );
    expect(rightOnly.onlyRight).toHaveLength(1);
  });

  it('同一 Agent 同名多实例保留数组并汇总实例', () => {
    const result = compareAgents(
      [
        record({ path: '/c/foo/SKILL.md', hash: 'h1' }),
        record({
          path: '/wsl/foo/SKILL.md',
          instanceId: 'claude:wsl',
          hash: 'h3',
        }),
        record({
          path: '/x/foo/SKILL.md',
          agent: cursor,
          instanceId: 'cursor:global',
          hash: 'h2',
        }),
      ],
      'claude-code',
      cursor,
    );
    expect(result.common[0]?.left).toHaveLength(2);
    expect(result.common[0]?.right).toHaveLength(1);
    expect(result.common[0]?.instances).toEqual(['claude:global', 'claude:wsl', 'cursor:global']);
    expect(result.common[0]?.sameContent).toBe(false);
  });

  it('过滤来源缓存与 stale 记录', () => {
    const result = compareAgents(
      [
        record({ path: '/src/foo/SKILL.md', origin: 'source' }),
        record({ path: '/stale/bar/SKILL.md', stale: true, frontmatter: { name: 'bar' } }),
      ],
      'claude-code',
      cursor,
    );
    expect(result.onlyLeft).toHaveLength(0);
    expect(result.onlyRight).toHaveLength(0);
    expect(result.common).toHaveLength(0);
  });

  it('两侧都为空返回空清单', () => {
    const result = compareAgents([], 'claude-code', cursor);
    expect(result).toMatchObject({ onlyLeft: [], onlyRight: [], common: [] });
  });
});