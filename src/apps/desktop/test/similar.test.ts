import { describe, expect, it, beforeEach } from 'vitest';
import type { SimilarityGroup, SkillRecord } from '@manage-skills/core';
import { filterGroupsByTags, runSimilarityInWorker } from '../src/features/similar/similarity-client';
import {
  buildPairCompareTarget,
  listGroupMembers,
  planQueueKeep,
  summarizeSimilarityGroups,
} from '../src/features/similar/SimilarView';
import { makePairKey, useUiStore } from '../src/store';

function makeRecord(overrides: Partial<SkillRecord> & { path: string; name: string }): SkillRecord {
  const { path, name, ...rest } = overrides;
  return {
    agent: 'cursor',
    scope: 'user',
    path,
    relativePath: `${name}/SKILL.md`,
    status: 'ok',
    frontmatter: {
      name,
      description: `${name} description`,
      tags: [],
    },
    hash: `hash-${name}`,
    size: 100,
    mtimeMs: 1000,
    ...rest,
  };
}

describe('desktop tag & similarity view logic', () => {
  beforeEach(() => {
    useUiStore.setState({
      view: 'skills',
      search: '',
      filters: { source: '', state: '', tags: [] },
      selections: {},
      ignoredPairs: [],
      similarityThreshold: 0.6,
    });
  });

  it('toggles and clears tags without clearing source/state filters', () => {
    const store = useUiStore.getState();
    store.setFilters({ source: 'cursor', state: 'ok' });
    store.toggleTag('pdf');
    store.toggleTag('review');
    expect(useUiStore.getState().filters.tags).toEqual(['pdf', 'review']);

    useUiStore.getState().clearTags();
    expect(useUiStore.getState().filters.tags).toEqual([]);
    expect(useUiStore.getState().filters.source).toBe('cursor');
    expect(useUiStore.getState().filters.state).toBe('ok');
  });

  it('computes similarity groups, respects ignoredPairs, and filters by tags', async () => {
    const a = makeRecord({
      path: '/a/SKILL.md',
      name: 'pdf-helper',
      frontmatter: { name: 'pdf-helper', description: 'extract tables from pdf documents', tags: ['pdf'] },
    });
    const b = makeRecord({
      path: '/b/SKILL.md',
      name: 'pdf-extractor',
      agent: 'claude-code',
      frontmatter: { name: 'pdf-extractor', description: 'extract tables from pdf documents', tags: ['pdf', 'internal'] },
    });
    const body = '---\nname: pdf\ndescription: extract tables from pdf documents\n---\nRead pdf pages and extract structured tables into markdown format cleanly.';
    const contents = {
      [a.path]: body,
      [b.path]: body,
    };

    const result = await runSimilarityInWorker({
      records: [a, b],
      contents,
      showThreshold: 0.6,
      ignoredPairs: [],
    });
    expect(result.groups).toHaveLength(1);
    expect(result.groups[0]!.pairs[0]!.descriptionScore).toBeGreaterThan(0.8);
    expect(result.groups[0]!.pairs[0]!.bodyScore).toBeGreaterThan(0.8);

    const byPath = new Map([
      [a.path, a],
      [b.path, b],
    ]);
    expect(filterGroupsByTags(result.groups, byPath, ['pdf'])).toHaveLength(1);
    expect(filterGroupsByTags(result.groups, byPath, ['pdf', 'internal'])).toHaveLength(1);
    expect(filterGroupsByTags(result.groups, byPath, ['nonexistent'])).toHaveLength(0);

    // 标记忽略后不再出现
    useUiStore.getState().ignorePair(a.path, b.path);
    const ignoredResult = await runSimilarityInWorker({
      records: [a, b],
      contents,
      showThreshold: 0.6,
      ignoredPairs: useUiStore.getState().ignoredPairs,
    });
    expect(ignoredResult.groups).toHaveLength(0);
    expect(useUiStore.getState().ignoredPairs).toContain(makePairKey(a.path, b.path));
  });

  it('语义组计入顶部计数、参与标签过滤并渲染成员卡片状态', () => {
    const a = makeRecord({
      path: '/a/SKILL.md',
      name: 'pdf-helper',
      frontmatter: { name: 'pdf-helper', description: 'extract tables', tags: ['pdf'] },
    });
    const b = makeRecord({
      path: '/b/SKILL.md',
      name: 'pdf-extractor',
      frontmatter: { name: 'pdf-extractor', description: 'pull tables', tags: ['pdf'] },
    });
    const c = makeRecord({
      path: '/c/SKILL.md',
      name: 'git-helper',
      frontmatter: { name: 'git-helper', description: 'git chores', tags: ['git'] },
    });
    const byPath = new Map([
      [a.path, a],
      [b.path, b],
      [c.path, c],
    ]);
    const semanticGroups: SimilarityGroup[] = [
      {
        id: 'semantic:pdf',
        members: [a.path, b.path],
        score: 0.88,
        chained: false,
        pairs: [{ a: a.path, b: b.path, score: 0.88, descriptionScore: 0, bodyScore: 0, vectorScore: 0.9, signals: 'vector' }],
        hasVector: true,
      },
      {
        id: 'semantic:git',
        members: [c.path],
        score: 0.7,
        chained: false,
        pairs: [],
        hasVector: true,
      },
    ];

    // 无标签筛选时语义组计入顶部总数；词法组为空也不显示空状态
    const all = summarizeSimilarityGroups([], semanticGroups);
    expect(all.totalGroups).toBe(2);
    expect(all.isEmpty).toBe(false);
    expect(all.showSemanticSection).toBe(true);

    // 标签过滤作用于语义组
    const visibleSemanticGroups = filterGroupsByTags(semanticGroups, byPath, ['pdf']);
    expect(visibleSemanticGroups).toHaveLength(1);
    expect(visibleSemanticGroups[0]!.id).toBe('semantic:pdf');
    const filtered = summarizeSimilarityGroups([], visibleSemanticGroups);
    expect(filtered.totalGroups).toBe(1);
    expect(filtered.isEmpty).toBe(false);

    // 两者都为空才显示空状态，且隐藏语义区段
    const empty = summarizeSimilarityGroups([], filterGroupsByTags(semanticGroups, byPath, ['none']));
    expect(empty.totalGroups).toBe(0);
    expect(empty.isEmpty).toBe(true);
    expect(empty.showSemanticSection).toBe(false);

    // 成员卡片：名称、标签、已入队与待归档状态
    const members = listGroupMembers(visibleSemanticGroups[0]!, byPath, { 'pdf-helper': a.path }, { [b.path]: a.path });
    expect(members.map((member) => member.name)).toEqual(['pdf-helper', 'pdf-extractor']);
    expect(members[0]).toMatchObject({ queued: true, archiving: false, tags: ['pdf'] });
    expect(members[1]).toMatchObject({ queued: false, archiving: true, tags: ['pdf'] });
  });

  it('语义组支持并排对比与保留入队', () => {
    const a = makeRecord({
      path: '/a/SKILL.md',
      name: 'pdf-helper',
      frontmatter: { name: 'pdf-helper', description: 'extract tables', tags: ['pdf'] },
    });
    const b = makeRecord({
      path: '/b/SKILL.md',
      name: 'pdf-extractor',
      frontmatter: { name: 'pdf-extractor', description: 'pull tables', tags: ['pdf'] },
    });
    const byPath = new Map([
      [a.path, a],
      [b.path, b],
    ]);
    const group: SimilarityGroup = {
      id: 'semantic:pdf',
      members: [a.path, b.path],
      score: 0.88,
      chained: false,
      pairs: [{ a: a.path, b: b.path, score: 0.88, descriptionScore: 0, bodyScore: 0, vectorScore: 0.9, signals: 'vector' }],
      hasVector: true,
    };

    // 并排对比接线：带上所属组与两两路径
    expect(buildPairCompareTarget(group, group.pairs[0]!)).toEqual({
      group,
      a: a.path,
      b: b.path,
    });

    // 保留入队：不同名副本待归档
    const plan = planQueueKeep(group, a, byPath);
    expect(plan.kind).toBe('queued');
    if (plan.kind === 'queued') {
      expect(plan.name).toBe('pdf-helper');
      expect(plan.archivePaths).toEqual([b.path]);
      expect(plan.notice).toContain('待归档 1 个改名副本');
    }

    // 同名副本不产生归档项
    const sameNameGroup: SimilarityGroup = {
      ...group,
      members: [a.path, makeRecord({ path: '/b2/SKILL.md', name: 'pdf-helper' }).path],
    };
    const sameNameByPath = new Map([
      [a.path, a],
      ['/b2/SKILL.md', makeRecord({ path: '/b2/SKILL.md', name: 'pdf-helper' })],
    ]);
    const sameNamePlan = planQueueKeep(sameNameGroup, a, sameNameByPath);
    expect(sameNamePlan).toMatchObject({ kind: 'queued', archivePaths: [] });

    // 不可同步技能被拒绝且不入队
    const stale = makeRecord({ path: '/c/SKILL.md', name: 'stale-helper', stale: true });
    const rejected = planQueueKeep(group, stale, new Map([[stale.path, stale]]));
    expect(rejected.kind).toBe('rejected');
    if (rejected.kind === 'rejected') {
      expect(rejected.notice).toContain('不可同步');
    }
  });
});
