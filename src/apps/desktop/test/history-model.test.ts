import { describe, expect, it } from 'vitest';
import type { HistoryEntry, SkillRecord } from '@manage-skills/core';
import { entriesForSkill, pairAt } from '../src/features/history/history-model';

function entry(overrides: Partial<HistoryEntry>): HistoryEntry {
  return {
    path: 'C:/home/.claude/skills/demo/SKILL.md',
    agent: 'claude-code',
    name: 'demo',
    hash: 'h1',
    size: 1,
    mtimeMs: 1,
    cause: 'scan',
    recordedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

function record(overrides: Partial<SkillRecord> = {}): SkillRecord {
  return {
    id: 'claude-code:demo/SKILL.md',
    instanceId: 'claude-code:global',
    agent: 'claude-code',
    root: 'C:/home/.claude/skills',
    path: 'C:/home/.claude/skills/demo/SKILL.md',
    relativePath: 'demo/SKILL.md',
    hash: 'h1',
    size: 1,
    mtimeMs: 1,
    frontmatter: { name: 'demo' },
    status: 'ok',
    ...overrides,
  };
}

describe('版本历史模型', () => {
  it('按路径取历史并要求新→旧排序', () => {
    const entries = [
      entry({ hash: 'old', recordedAt: '2026-12-01T00:00:00.000Z' }),
      entry({ hash: 'new', recordedAt: '2026-12-03T00:00:00.000Z' }),
    ];
    const result = entriesForSkill(entries, record());
    expect(result.map((item) => item.hash)).toEqual(['new', 'old']);
  });

  it('路径无记录时退回按技能名匹配', () => {
    const entries = [entry({ path: '/moved/SKILL.md', name: 'demo' })];
    expect(entriesForSkill(entries, record())).toHaveLength(1);
  });

  it('相邻两版选择：第 0 条与第 1 条对比，最后一条没有旧版', () => {
    const entries = [entry({ hash: 'c' }), entry({ hash: 'b' }), entry({ hash: 'a' })];
    expect(pairAt(entries, 0)).toEqual({ newer: entries[0], older: entries[1] });
    expect(pairAt(entries, 2)).toEqual({ newer: entries[2], older: undefined });
  });
});