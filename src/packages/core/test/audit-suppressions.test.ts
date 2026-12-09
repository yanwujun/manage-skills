import { describe, expect, it } from 'vitest';
import {
  filterSuppressedFindings,
  loadAuditSuppressions,
  saveAuditSuppressions,
  suppressionKey,
  type AuditSuppressionEntry,
  type Finding,
} from '../src/index.js';
import { createMemoryFs } from './helpers/memory-fs.js';

const FILE = '/home/dev/.manage-skills/audit-suppressions.json';

function finding(overrides: Partial<Finding> = {}): Finding {
  return {
    id: 'drift:foo',
    kind: 'drift',
    severity: 'info',
    title: '跨根差异：foo',
    message: '',
    suggestion: '',
    evidence: {},
    sides: [
      {
        skillName: 'foo',
        agent: 'claude-code',
        instanceId: 'claude',
        root: '/a',
        path: '/a/foo/SKILL.md',
        relativePath: 'foo/SKILL.md',
        hash: 'h1',
        mtimeMs: 1,
        size: 1,
      },
      {
        skillName: 'foo',
        agent: 'cursor',
        instanceId: 'cursor',
        root: '/b',
        path: '/b/foo/SKILL.md',
        relativePath: 'foo/SKILL.md',
        hash: 'h2',
        mtimeMs: 1,
        size: 1,
      },
    ],
    ...overrides,
  };
}

describe('抑制 key', () => {
  it('与 side 顺序无关', () => {
    const sides = [
      { path: '/a/SKILL.md', hash: 'h1' },
      { path: '/b/SKILL.md', hash: 'h2' },
    ];
    expect(suppressionKey('drift', sides)).toBe(suppressionKey('drift', [...sides].reverse()));
  });
});

describe('抑制表读写', () => {
  it('保存后可读回', async () => {
    const { fs } = createMemoryFs();
    const entry: AuditSuppressionEntry = {
      key: 'invalid:/a/SKILL.md#h1',
      kind: 'invalid',
      sides: [{ path: '/a/SKILL.md', hash: 'h1' }],
      createdAt: '2026-12-09T00:00:00.000Z',
    };
    await saveAuditSuppressions(fs, FILE, [entry]);
    const loaded = await loadAuditSuppressions(fs, FILE);
    expect(loaded.error).toBeUndefined();
    expect(loaded.entries).toEqual([entry]);
  });

  it('文件不存在视为空表', async () => {
    const { fs } = createMemoryFs();
    expect(await loadAuditSuppressions(fs, FILE)).toEqual({ entries: [] });
  });

  it('损坏文件返回空表与错误', async () => {
    const { fs } = createMemoryFs({ [FILE]: '{not json' });
    const loaded = await loadAuditSuppressions(fs, FILE);
    expect(loaded.entries).toEqual([]);
    expect(loaded.error).toContain('解析失败');
  });
});

describe('过滤抑制项', () => {
  it('key 匹配时剔除，内容变化后重新出现', () => {
    const target = finding();
    const entry: AuditSuppressionEntry = {
      key: suppressionKey('drift', target.sides),
      kind: 'drift',
      sides: target.sides.map((side) => ({ path: side.path, hash: side.hash })),
      createdAt: '2026-12-09T00:00:00.000Z',
    };

    expect(filterSuppressedFindings([target], [entry])).toHaveLength(0);

    const changed = finding();
    changed.sides = changed.sides.map((side, index) =>
      index === 0 ? { ...side, hash: 'changed' } : side,
    );
    expect(filterSuppressedFindings([changed], [entry])).toHaveLength(1);
  });
});