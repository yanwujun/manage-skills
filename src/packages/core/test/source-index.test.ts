import { describe, expect, it } from 'vitest';
import {
  buildSourceRecords,
  buildSourceReview,
  refreshIndex,
  scanSourceRepo,
  type SourceGitRunner,
  type SourceReviewSnapshot,
} from '../src/index.js';
import { createMemoryFs } from './helpers/memory-fs.js';

const ROOT = '/cache/sources/example';
const INDEX = '/home/dev/.manage-skills/index.json';
const SOURCE = { id: 'example-1234', url: 'https://github.com/a/example.git', label: 'Example' };
const SKILL = (name: string, body = '正文') =>
  `---\nname: ${name}\ndescription: ${name} 描述\n---\n\n${body}\n`;

function gitStub(diff: Record<string, string[]> = {}, head = 'head2'): SourceGitRunner {
  return {
    async clone() {},
    async pull() {},
    async head() {
      return head;
    },
    async diffNames(_dir, from, to) {
      return diff[`${from}..${to}`] ?? [];
    },
  };
}

async function scan(files: Record<string, string>) {
  return scanSourceRepo(createMemoryFs(files).fs, ROOT);
}

describe('源记录合并', () => {
  it('无审阅基准时标记未审，有基准且一致时已审', async () => {
    const result = await scan({
      [`${ROOT}/alpha/SKILL.md`]: SKILL('alpha'),
    });
    const entry = result.skills[0]!;

    const fresh = buildSourceRecords({ ...SOURCE }, ROOT, result.skills, result.license, null);
    expect(fresh[0]?.unreviewed).toBe(true);
    expect(fresh[0]?.reviewedHash).toBeUndefined();
    expect(fresh[0]?.origin).toBe('source');
    expect(fresh[0]?.id).toBe('source:example-1234:alpha');

    const reviewed: SourceReviewSnapshot = {
      skills: { alpha: { hash: entry.hash, reviewedCommit: 'c1' } },
    };
    const unchanged = buildSourceRecords({ ...SOURCE }, ROOT, result.skills, result.license, reviewed);
    expect(unchanged[0]?.unreviewed).toBe(false);
    expect(unchanged[0]?.reviewedHash).toBe(entry.hash);
  });

  it('内容变化后重新变为未审', async () => {
    const before = await scan({ [`${ROOT}/alpha/SKILL.md`]: SKILL('alpha', 'v1') });
    const reviewed: SourceReviewSnapshot = {
      skills: { alpha: { hash: before.skills[0]!.hash, reviewedCommit: 'c1' } },
    };
    const after = await scan({ [`${ROOT}/alpha/SKILL.md`]: SKILL('alpha', 'v2') });
    const records = buildSourceRecords({ ...SOURCE }, ROOT, after.skills, after.license, reviewed);
    expect(records[0]?.unreviewed).toBe(true);
    expect(records[0]?.reviewedHash).toBe(before.skills[0]!.hash);
  });
});

describe('索引刷新保留源状态', () => {
  it('重复扫描保留 unreviewed、reviewedHash 与 tagState', async () => {
    const result = await scan({ [`${ROOT}/alpha/SKILL.md`]: SKILL('alpha') });
    const memory = createMemoryFs({
      [`${ROOT}/alpha/SKILL.md`]: SKILL('alpha'),
    });
    const records = buildSourceRecords({ ...SOURCE }, ROOT, result.skills, result.license, null);
    const first = await refreshIndex(memory.fs, INDEX, records, new Date('2026-12-01T00:00:00Z'));
    expect(first.skills[0]?.unreviewed).toBe(true);

    first.skills[0]!.tagState = { added: ['keep'], removed: [] };
    const { saveIndex } = await import('../src/index.js');
    await saveIndex(memory.fs, INDEX, first);

    const second = await refreshIndex(memory.fs, INDEX, records, new Date('2026-12-02T00:00:00Z'));
    expect(second.skills[0]?.unreviewed).toBe(true);
    expect(second.skills[0]?.tagState).toEqual({ added: ['keep'], removed: [] });
  });

  it('源移除后旧条目标记 stale', async () => {
    const result = await scan({ [`${ROOT}/alpha/SKILL.md`]: SKILL('alpha') });
    const memory = createMemoryFs({ [`${ROOT}/alpha/SKILL.md`]: SKILL('alpha') });
    const records = buildSourceRecords({ ...SOURCE }, ROOT, result.skills, result.license, null);
    await refreshIndex(memory.fs, INDEX, records, new Date('2026-12-01T00:00:00Z'));

    const afterRemoval = await refreshIndex(memory.fs, INDEX, [], new Date('2026-12-02T00:00:00Z'));
    expect(afterRemoval.skills[0]?.stale).toBe(true);
  });
});

describe('按源审阅数据', () => {
  it('首次接入列出全部文件', async () => {
    const memory = createMemoryFs({
      [`${ROOT}/alpha/SKILL.md`]: SKILL('alpha'),
      [`${ROOT}/alpha/scripts/run.sh`]: 'echo hi',
    });
    const result = await scanSourceRepo(memory.fs, ROOT);
    const changes = await buildSourceReview(
      memory.fs,
      gitStub(),
      ROOT,
      result.skills,
      null,
      'head1',
    );
    expect(changes).toHaveLength(1);
    expect(changes[0]?.change).toBe('added');
    expect(changes[0]?.files).toHaveLength(2);
    expect(changes[0]?.files).toContain('alpha/SKILL.md');
    expect(changes[0]?.files).toContain('alpha/scripts/run.sh');
  });

  it('仅附属文件变化也会出现在审阅中', async () => {
    const memory = createMemoryFs({
      [`${ROOT}/alpha/SKILL.md`]: SKILL('alpha'),
      [`${ROOT}/alpha/scripts/run.sh`]: 'echo v2',
    });
    const result = await scanSourceRepo(memory.fs, ROOT);
    const state: SourceReviewSnapshot = {
      skills: { alpha: { hash: 'old-hash', reviewedCommit: 'c1' } },
    };
    const changes = await buildSourceReview(
      memory.fs,
      gitStub({ 'c1..head2': ['alpha/scripts/run.sh', 'other/SKILL.md'] }),
      ROOT,
      result.skills,
      state,
      'head2',
    );
    expect(changes[0]?.change).toBe('modified');
    expect(changes[0]?.files).toEqual(['alpha/scripts/run.sh']);
  });

  it('跳过的技能保留自己的 reviewedCommit', async () => {
    const memory = createMemoryFs({
      [`${ROOT}/alpha/SKILL.md`]: SKILL('alpha', 'v2'),
      [`${ROOT}/beta/SKILL.md`]: SKILL('beta'),
    });
    const result = await scanSourceRepo(memory.fs, ROOT);
    const alpha = result.skills.find((item) => item.relativeDir === 'alpha')!;
    const beta = result.skills.find((item) => item.relativeDir === 'beta')!;
    const state: SourceReviewSnapshot = {
      skills: {
        alpha: { hash: 'old-alpha', reviewedCommit: 'c-alpha' },
        beta: { hash: beta.hash, reviewedCommit: 'c-beta' },
      },
    };
    const changes = await buildSourceReview(
      memory.fs,
      gitStub({ 'c-alpha..head3': ['alpha/SKILL.md'] }),
      ROOT,
      result.skills,
      state,
      'head3',
    );
    expect(changes.map((item) => item.relativeDir)).toEqual(['alpha']);
    expect(changes[0]?.reviewedCommit).toBe('c-alpha');
    expect(changes[0]?.currentHash).toBe(alpha.hash);
  });

  it('删除的技能以 deleted 出现', async () => {
    const memory = createMemoryFs({});
    const state: SourceReviewSnapshot = {
      skills: { gone: { hash: 'old', reviewedCommit: 'c1' } },
    };
    const changes = await buildSourceReview(
      memory.fs,
      gitStub({ 'c1..head4': ['gone/SKILL.md'] }),
      ROOT,
      [],
      state,
      'head4',
    );
    expect(changes[0]?.change).toBe('deleted');
    expect(changes[0]?.files).toEqual(['gone/SKILL.md']);
  });
});