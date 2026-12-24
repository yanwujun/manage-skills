import { execFile } from 'node:child_process';
import { promises as fsp } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { saveIndex, type ManageSkillsIndex, type SkillRecord } from '@manage-skills/core';
import { createNodePromotionHost, runPromote } from '../src/commands/promote.js';
import { runTarget } from '../src/commands/target.js';
import { createNodeFs } from '../src/io/node-fs.js';

const run = promisify(execFile);

async function git(args: string[], cwd?: string): Promise<string> {
  const { stdout } = await run('git', args, { cwd });
  return stdout;
}

let workDir = '';
let home = '';
let hub = '';
let skillDir = '';
let bareRepo = '';
let previousHome = '';

function indexWith(overrides: Partial<SkillRecord> = {}): ManageSkillsIndex {
  return {
    schemaVersion: 2,
    generatedAt: '2026-12-02T00:00:00.000Z',
    skills: [
      {
        id: 'local:alpha',
        instanceId: 'local',
        agent: 'custom',
        root: dirOfSkill(),
        path: join(skillDir, 'SKILL.md'),
        relativePath: 'alpha/SKILL.md',
        hash: 'hash-alpha',
        size: 10,
        mtimeMs: 1000,
        frontmatter: { name: 'alpha' },
        status: 'ok',
        ...overrides,
      },
    ],
  };
}

function dirOfSkill(): string {
  return skillDir;
}

beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), 'manage-skills-cli-promote-'));
  home = join(workDir, 'home');
  hub = join(workDir, 'hub');
  skillDir = join(workDir, 'skills', 'alpha');
  await fsp.mkdir(join(skillDir, 'scripts'), { recursive: true });
  await fsp.writeFile(join(skillDir, 'SKILL.md'), '---\nname: alpha\n---\n\n正文\n', 'utf8');
  await fsp.writeFile(join(skillDir, 'scripts', 'run.sh'), 'echo hi', 'utf8');

  const repo = join(workDir, 'target-src');
  await fsp.mkdir(repo, { recursive: true });
  await fsp.writeFile(join(repo, 'README.md'), '# hub', 'utf8');
  await git(['init'], repo);
  await git(['-c', 'user.name=test', '-c', 'user.email=test@example.com', 'add', '.'], repo);
  await git(
    ['-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-m', 'init'],
    repo,
  );
  bareRepo = join(workDir, 'target.git');
  await git(['clone', '--bare', repo, bareRepo]);

  previousHome = process.env['USERPROFILE'] ?? '';
  process.env['USERPROFILE'] = home;
  process.env['HOME'] = home;
  await fsp.mkdir(home, { recursive: true });
}, 60_000);

afterAll(async () => {
  if (previousHome) process.env['USERPROFILE'] = previousHome;
  else delete process.env['USERPROFILE'];
  await rm(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}, 60_000);

describe('CLI promote / target', () => {
  it('配置目标仓库并提升已审技能（含附属文件）', async () => {
    expect(
      await runTarget({
        action: 'set',
        url: pathToFileURL(bareRepo).href,
        path: hub,
      }),
    ).toBe(0);
    await saveIndex(createNodeFs(), join(home, '.manage-skills', 'index.json'), indexWith());

    expect(await runPromote({ target: 'alpha' })).toBe(0);
    expect(await fsp.readFile(join(hub, 'kept', 'alpha', 'SKILL.md'), 'utf8')).toContain('name: alpha');
    expect(await fsp.readFile(join(hub, 'kept', 'alpha', 'scripts', 'run.sh'), 'utf8')).toBe('echo hi');

    const status = await git(['status', '--porcelain'], hub);
    expect(status).toContain('kept/');
    const ledger = JSON.parse(
      await fsp.readFile(join(home, '.manage-skills', 'promotions.json'), 'utf8'),
    ) as { entries: Array<{ relativeDir: string }> };
    expect(ledger.entries[0]?.relativeDir).toBe('kept/alpha');
  }, 60_000);

  it('拒绝未审技能', async () => {
    await saveIndex(
      createNodeFs(),
      join(home, '.manage-skills', 'index.json'),
      indexWith({ unreviewed: true }),
    );
    expect(await runPromote({ target: 'alpha' })).toBe(1);
  });

  it('拒绝 frontmatter name 越界的技能', async () => {
    await saveIndex(
      createNodeFs(),
      join(home, '.manage-skills', 'index.json'),
      indexWith({ frontmatter: { name: '../../escape' } }),
    );
    expect(
      await runPromote({ target: 'alpha', path: join(skillDir, 'SKILL.md') }),
    ).toBe(1);
    await expect(fsp.stat(join(hub, '..', 'escape'))).rejects.toThrow();
    await expect(fsp.stat(join(workDir, 'escape'))).rejects.toThrow();
  });

  it('promotion host 拒绝写入 kept 之外的目录', async () => {
    const promotionHost = createNodePromotionHost(hub, join(workDir, 'backups'));
    await expect(
      promotionHost.copySkillDir(skillDir, join(hub, 'outside'), { replace: false }),
    ).rejects.toThrow('kept 目录内');
    await expect(fsp.stat(join(hub, 'outside'))).rejects.toThrow();
  });

  it('target status 输出分支与未提交文件', async () => {
    const code = await runTarget({ action: 'status', json: true });
    expect(code).toBe(0);
  });

  it('拒绝非法目标仓库地址且不写配置', async () => {
    const configFile = join(home, '.manage-skills', 'config.json');
    const badHub = join(workDir, 'bad-hub');
    const before = await fsp.readFile(configFile, 'utf8').catch(() => null);
    for (const bad of ['--upload-pack=evil', 'ext::sh -c id', 'foo://host/repo']) {
      expect(await runTarget({ action: 'set', url: bad, path: badHub })).toBe(1);
      expect(await fsp.readFile(configFile, 'utf8').catch(() => null)).toBe(before);
    }
    await expect(fsp.stat(badHub)).rejects.toThrow();
  });
});