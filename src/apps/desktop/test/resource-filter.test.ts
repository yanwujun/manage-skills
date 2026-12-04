import { describe, expect, it } from 'vitest';
import type { ReadOnlyResource } from '@manage-skills/core';
import { filterResources } from '../src/features/catalog/resource-filter';

function resource(overrides: Partial<ReadOnlyResource>): ReadOnlyResource {
  return {
    kind: 'memory',
    agent: 'claude-code',
    name: 'CLAUDE.md',
    path: 'C:\\Users\\demo\\.claude\\CLAUDE.md',
    size: 100,
    mtimeMs: 0,
    ...overrides,
  };
}

const items = [
  resource({}),
  resource({ agent: 'cursor', name: 'rules.md', path: 'C:\\Users\\demo\\.cursor\\rules\\rules.md' }),
  resource({
    agent: 'cursor',
    name: 'reviewer.md',
    path: 'C:\\Users\\demo\\.cursor\\agents\\reviewer.md',
    kind: 'subagents',
  }),
];

describe('只读资源筛选', () => {
  it('空关键词与空来源返回全部条目', () => {
    expect(filterResources(items, '', '')).toEqual(items);
    expect(filterResources(items, '   ', '')).toEqual(items);
  });

  it('按名称匹配', () => {
    const result = filterResources(items, 'REVIEWER', '');
    expect(result.map((item) => item.name)).toEqual(['reviewer.md']);
  });

  it('按完整路径匹配', () => {
    const result = filterResources(items, 'agents/reviewer', '');
    expect(result).toHaveLength(1);
    expect(result[0].path.replace(/\\/g, '/')).toContain('agents/reviewer');
    // Windows 反斜杠关键词与正斜杠等价
    expect(filterResources(items, 'agents\\reviewer', '')).toHaveLength(1);
  });

  it('按来源 Agent 匹配关键词', () => {
    expect(filterResources(items, 'cursor', '')).toHaveLength(2);
  });

  it('按来源 Agent 精确筛选', () => {
    const result = filterResources(items, '', 'cursor');
    expect(result).toHaveLength(2);
    expect(result.every((item) => item.agent === 'cursor')).toBe(true);
  });

  it('关键词与来源同时生效', () => {
    expect(filterResources(items, 'rules', 'cursor').map((item) => item.name)).toEqual([
      'rules.md',
    ]);
    expect(filterResources(items, 'rules', 'claude-code')).toEqual([]);
  });
});