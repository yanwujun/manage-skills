import { describe, expect, it } from 'vitest';
import type { SkillRecord } from '@manage-skills/core';
import { buildSyncQueue } from '../src/features/sync/queue';

function record(overrides: Partial<SkillRecord> = {}): SkillRecord {
  return {
    id: 'claude:foo/SKILL.md',
    instanceId: 'claude',
    agent: 'claude-code',
    root: 'C:\\skills',
    path: 'C:\\skills\\foo\\SKILL.md',
    relativePath: 'foo/SKILL.md',
    hash: 'h1',
    size: 10,
    mtimeMs: 1000,
    frontmatter: { name: 'foo' },
    status: 'ok',
    ...overrides,
  };
}

describe('buildSyncQueue', () => {
  it('选边后以选中版本为来源、其余实例为目标', () => {
    const skills = [
      record({ path: 'C:\\a\\foo\\SKILL.md', instanceId: 'a', hash: 'h1' }),
      record({ path: 'C:\\b\\foo\\SKILL.md', instanceId: 'b', hash: 'h2' }),
    ];
    const queue = buildSyncQueue(skills, { foo: 'C:\\a\\foo\\SKILL.md' });

    expect(queue).toHaveLength(1);
    expect(queue[0]?.sourcePath).toBe('C:\\a\\foo\\SKILL.md');
    expect(queue[0]?.targetPath).toBe('C:\\b\\foo\\SKILL.md');
    expect(queue[0]).toMatchObject({ sourceRoot: 'C:\\skills', targetRoot: 'C:\\skills' });
  });

  it('只读来源、未审与 stale 记录不进入冲突队列，也不能被选为来源', () => {
    const activeA = record({ path: 'C:\\a\\foo\\SKILL.md', instanceId: 'a', hash: 'h1' });
    const activeB = record({ path: 'C:\\b\\foo\\SKILL.md', instanceId: 'b', hash: 'h2' });
    const source = record({ path: 'C:\\s\\foo\\SKILL.md', instanceId: 's', hash: 'h3', origin: 'source' });
    const unreviewed = record({
      path: 'C:\\u\\foo\\SKILL.md',
      instanceId: 'u',
      hash: 'h4',
      unreviewed: true,
    });
    const stale = record({ path: 'C:\\t\\foo\\SKILL.md', instanceId: 't', hash: 'h5', stale: true });

    const queue = buildSyncQueue([activeA, activeB, source, unreviewed, stale], {
      foo: activeA.path,
    });
    expect(queue).toHaveLength(1);
    expect(queue[0]?.sourcePath).toBe(activeA.path);
    expect(queue[0]?.targetPath).toBe(activeB.path);

    expect(
      buildSyncQueue([activeA, activeB, source, unreviewed, stale], { foo: source.path }),
    ).toEqual([]);
    expect(
      buildSyncQueue([activeA, activeB, source, unreviewed, stale], { foo: stale.path }),
    ).toEqual([]);
  });

  it('归档目标或保留方不可同步时不生成归档条目', () => {
    const keep = record({ path: 'C:\\a\\keep\\SKILL.md', hash: 'h1' });
    const sourceTarget = record({
      path: 'C:\\b\\old\\SKILL.md',
      hash: 'h2',
      origin: 'source',
    });
    const unreviewedTarget = record({
      path: 'C:\\c\\old\\SKILL.md',
      hash: 'h3',
      unreviewed: true,
    });
    const staleKeep = record({ path: 'C:\\d\\keep\\SKILL.md', hash: 'h4', stale: true });
    const target = record({ path: 'C:\\e\\old\\SKILL.md', hash: 'h5' });

    expect(
      buildSyncQueue([keep, sourceTarget, unreviewedTarget], {}, {
        [sourceTarget.path]: keep.path,
        [unreviewedTarget.path]: keep.path,
      }),
    ).toEqual([]);
    expect(buildSyncQueue([staleKeep, target], {}, { [target.path]: staleKeep.path })).toEqual([]);
  });

  it('三实例生成两条同步项', () => {
    const skills = [
      record({ path: 'C:\\a\\foo\\SKILL.md', instanceId: 'a', hash: 'h1' }),
      record({ path: 'C:\\b\\foo\\SKILL.md', instanceId: 'b', hash: 'h2' }),
      record({ path: 'C:\\c\\foo\\SKILL.md', instanceId: 'c', hash: 'h3' }),
    ];
    const queue = buildSyncQueue(skills, { foo: 'C:\\b\\foo\\SKILL.md' });
    expect(queue.map((item) => item.targetPath).sort()).toEqual([
      'C:\\a\\foo\\SKILL.md',
      'C:\\c\\foo\\SKILL.md',
    ]);
  });

  it('标记跳过不进入队列', () => {
    const skills = [
      record({ path: 'C:\\a\\foo\\SKILL.md', hash: 'h1' }),
      record({ path: 'C:\\b\\foo\\SKILL.md', hash: 'h2' }),
    ];
    expect(buildSyncQueue(skills, { foo: 'skip' })).toHaveLength(0);
  });

  it('未选边不进入队列', () => {
    const skills = [
      record({ path: 'C:\\a\\foo\\SKILL.md', hash: 'h1' }),
      record({ path: 'C:\\b\\foo\\SKILL.md', hash: 'h2' }),
    ];
    expect(buildSyncQueue(skills, {})).toHaveLength(0);
  });
});