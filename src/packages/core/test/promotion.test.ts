import { describe, expect, it } from 'vitest';
import {
  defaultTargetRepoPath,
  ensureTargetRepo,
  loadPromotions,
  promoteSkill,
  resolvePromotionPath,
  targetRepoName,
  type PromotionHost,
  type SkillRecord,
} from '../src/index.js';
import { createMemoryFs } from './helpers/memory-fs.js';

const HOME = '/home/dev';
const TARGET = '/home/dev/.manage-skills/target/hub';
const LEDGER = '/home/dev/.manage-skills/promotions.json';

function record(overrides: Partial<SkillRecord> = {}): SkillRecord {
  return {
    id: 'source:src-a:pdf-helper',
    instanceId: 'source:src-a',
    agent: 'custom',
    root: '/cache/sources/src-a',
    path: '/cache/sources/src-a/pdf-helper/SKILL.md',
    relativePath: 'pdf-helper/SKILL.md',
    hash: 'hash-1',
    size: 10,
    mtimeMs: 1000,
    frontmatter: { name: 'pdf-helper' },
    status: 'ok',
    origin: 'source',
    sourceId: 'src-a',
    sourceUrl: 'https://github.com/a/skills.git',
    unreviewed: false,
    ...overrides,
  };
}

function host(): { host: PromotionHost; calls: Array<{ from: string; to: string; replace: boolean }> } {
  const calls: Array<{ from: string; to: string; replace: boolean }> = [];
  return {
    calls,
    host: {
      async copySkillDir(from, to, options) {
        calls.push({ from, to, replace: options.replace });
      },
    },
  };
}

describe('目标仓库解析', () => {
  it('默认路径使用仓库名', () => {
    expect(targetRepoName('https://github.com/me/skills-hub.git')).toBe('skills-hub');
    expect(defaultTargetRepoPath(HOME, 'https://github.com/me/skills-hub.git')).toBe(
      '/home/dev/.manage-skills/target/skills-hub',
    );
  });

  it('本地 clone 已存在时复用，不克隆', async () => {
    const memory = createMemoryFs({ [`${TARGET}/README.md`]: '# hub' });
    let cloned = 0;
    const result = await ensureTargetRepo(
      memory.fs,
      { async clone() { cloned += 1; } },
      { url: 'https://github.com/a/hub.git', localPath: TARGET },
      HOME,
    );
    expect(result.cloned).toBe(false);
    expect(cloned).toBe(0);
  });

  it('不存在时克隆到指定路径', async () => {
    const memory = createMemoryFs();
    const clonedTo: string[] = [];
    const result = await ensureTargetRepo(
      memory.fs,
      { async clone(_url, dir) { clonedTo.push(dir); } },
      { url: 'https://github.com/a/hub.git', localPath: TARGET },
      HOME,
    );
    expect(result.cloned).toBe(true);
    expect(clonedTo).toEqual([TARGET]);
  });
});

describe('提升路径冲突', () => {
  it('同来源同名原地覆盖', async () => {
    const memory = createMemoryFs();
    const ledger = {
      version: 1,
      entries: [
        {
          skillName: 'pdf-helper',
          sourceId: 'src-a',
          relativeDir: 'kept/pdf-helper',
          contentHash: 'old',
          promotedAt: '2026-12-01T00:00:00Z',
        },
      ],
    };
    const decision = await resolvePromotionPath(memory.fs, TARGET, ledger, 'pdf-helper', 'src-a');
    expect(decision.relativeDir).toBe('kept/pdf-helper');
    expect(decision.replace).toBe(true);
  });

  it('不同来源同名追加 source-id 后缀', async () => {
    const memory = createMemoryFs();
    const ledger = {
      version: 1,
      entries: [
        {
          skillName: 'pdf-helper',
          sourceId: 'src-b',
          relativeDir: 'kept/pdf-helper',
          contentHash: 'old',
          promotedAt: '2026-12-01T00:00:00Z',
        },
      ],
    };
    const decision = await resolvePromotionPath(memory.fs, TARGET, ledger, 'pdf-helper', 'src-a');
    expect(decision.relativeDir).toBe('kept/pdf-helper--src-a');
    expect(decision.conflict).toBe(true);
  });

  it('无台账但磁盘已存在时按冲突处理', async () => {
    const memory = createMemoryFs({ [`${TARGET}/kept/pdf-helper/SKILL.md`]: 'x' });
    const decision = await resolvePromotionPath(
      memory.fs,
      TARGET,
      { version: 1, entries: [] },
      'pdf-helper',
      'src-a',
    );
    expect(decision.relativeDir).toBe('kept/pdf-helper--src-a');
  });
});

describe('提升执行', () => {
  it('复制技能目录并写台账', async () => {
    const memory = createMemoryFs();
    const fake = host();
    const result = await promoteSkill({
      record: record(),
      targetRoot: TARGET,
      ledgerPath: LEDGER,
      fs: memory.fs,
      host: fake.host,
      now: new Date('2026-12-02T00:00:00Z'),
    });

    expect(fake.calls).toEqual([
      {
        from: '/cache/sources/src-a/pdf-helper',
        to: '/home/dev/.manage-skills/target/hub/kept/pdf-helper',
        replace: false,
      },
    ]);
    expect(result.relativeDir).toBe('kept/pdf-helper');

    const ledger = await loadPromotions(memory.fs, LEDGER);
    expect(ledger.ledger.entries).toHaveLength(1);
    expect(ledger.ledger.entries[0]?.contentHash).toBe('hash-1');
  });

  it('拒绝未审与失效技能', async () => {
    const memory = createMemoryFs();
    const fake = host();
    await expect(
      promoteSkill({
        record: record({ unreviewed: true }),
        targetRoot: TARGET,
        ledgerPath: LEDGER,
        fs: memory.fs,
        host: fake.host,
      }),
    ).rejects.toThrow('未审');
    await expect(
      promoteSkill({
        record: record({ stale: true }),
        targetRoot: TARGET,
        ledgerPath: LEDGER,
        fs: memory.fs,
        host: fake.host,
      }),
    ).rejects.toThrow('失效');
    expect(fake.calls).toHaveLength(0);
  });

  it('同来源再次提升时替换', async () => {
    const memory = createMemoryFs();
    const fake = host();
    await promoteSkill({
      record: record(),
      targetRoot: TARGET,
      ledgerPath: LEDGER,
      fs: memory.fs,
      host: fake.host,
    });
    await promoteSkill({
      record: record({ hash: 'hash-2' }),
      targetRoot: TARGET,
      ledgerPath: LEDGER,
      fs: memory.fs,
      host: fake.host,
    });
    expect(fake.calls[1]?.replace).toBe(true);
    const ledger = await loadPromotions(memory.fs, LEDGER);
    expect(ledger.ledger.entries).toHaveLength(1);
    expect(ledger.ledger.entries[0]?.contentHash).toBe('hash-2');
  });
});
describe('提升名称与路径安全', () => {
  it('拒绝非法技能名且不调用复制宿主', async () => {
    const memory = createMemoryFs();
    const fake = host();
    for (const name of ['../outside', 'a/b', 'C:evil', 'bad\u0000name']) {
      await expect(
        promoteSkill({
          record: record({ frontmatter: { name } }),
          targetRoot: TARGET,
          ledgerPath: LEDGER,
          fs: memory.fs,
          host: fake.host,
        }),
      ).rejects.toThrow('非法技能名');
    }
    expect(fake.calls).toHaveLength(0);
  });

  it('拒绝包含路径分隔符的来源标识', async () => {
    const memory = createMemoryFs();
    await expect(
      resolvePromotionPath(
        memory.fs,
        TARGET,
        { version: 1, entries: [] },
        'pdf-helper',
        '../evil',
      ),
    ).rejects.toThrow('非法来源标识');
  });
});
