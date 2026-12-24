import { promises as fsp } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  hubCacheKey,
  loadPlan,
  saveIndex,
  type ManageSkillsIndex,
  type SkillRecord,
  type SyncPlan,
} from '@manage-skills/core';
import { runSyncPlan } from '../src/commands/sync.js';
import { createNodeFs } from '../src/io/node-fs.js';
import { hubCacheDir, indexPath, planPath } from '../src/io/paths.js';

const run = promisify(execFile);
const fs = createNodeFs();

let workDir = '';
let previousHome = '';
let previousUserProfile = '';

function useHome(home: string): void {
  process.env['HOME'] = home;
  process.env['USERPROFILE'] = home;
}

async function git(args: string[], cwd?: string): Promise<void> {
  await run('git', args, { cwd });
}

async function makeHubRepo(dir: string, name: string, body: string): Promise<string> {
  await fsp.mkdir(join(dir, 'kept', name), { recursive: true });
  await fsp.writeFile(
    join(dir, 'kept', name, 'SKILL.md'),
    `---\nname: ${name}\ndescription: ${name}\n---\n\n${body}\n`,
    'utf8',
  );
  await git(['init'], dir);
  await git(['add', '.'], dir);
  await git(
    ['-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-m', 'init'],
    dir,
  );
  return pathToFileURL(dir).href;
}

async function writeIndex(home: string, skills: SkillRecord[] = []): Promise<void> {
  const index: ManageSkillsIndex = {
    schemaVersion: 2,
    generatedAt: '2026-12-24T00:00:00.000Z',
    skills,
  };
  await saveIndex(fs, indexPath(home), index);
}

function captureLog(): { lines: string[] } {
  const lines: string[] = [];
  vi.spyOn(console, 'log').mockImplementation((...args) => {
    lines.push(args.map(String).join(' '));
  });
  return { lines };
}

async function latestPlan(home: string): Promise<SyncPlan> {
  const dir = join(home, '.manage-skills', 'plans');
  const files = (await fsp.readdir(dir)).filter((name) => name.endsWith('.json')).sort();
  const id = files[files.length - 1]!.replace(/\.json$/, '');
  const loaded = await loadPlan(fs, planPath(home, id));
  if (!loaded.plan) throw loaded.error ?? new Error('计划读取失败');
  return loaded.plan;
}

beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), 'manage-skills-cli-hub-cache-'));
  previousHome = process.env['HOME'] ?? '';
  previousUserProfile = process.env['USERPROFILE'] ?? '';
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  if (previousHome) process.env['HOME'] = previousHome;
  else delete process.env['HOME'];
  if (previousUserProfile) process.env['USERPROFILE'] = previousUserProfile;
  else delete process.env['USERPROFILE'];
  await rm(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}, 60_000);

describe('远程 hub 缓存隔离', () => {
  it('归一化 URL 得到稳定缓存键，路径段不会穿越', () => {
    const a = hubCacheKey('https://example.com/team/skills.git');
    const b = hubCacheKey('HTTPS://EXAMPLE.COM/team/skills/');
    expect(a).toBe(b);
    expect(a).toMatch(/^skills-[0-9a-f]{8}$/);

    const evil = hubCacheKey('https://example.com/../../etc/passwd');
    expect(evil).not.toContain('..');
    expect(evil).not.toContain('/');
    expect(evil).not.toContain('\\');

    const longName = hubCacheKey(`https://example.com/${'a'.repeat(300)}.git`);
    expect(longName.length).toBeLessThanOrEqual(60);
  });

  it('不同 URL 使用独立子目录，本地路径不使用远程缓存', () => {
    const home = join(workDir, 'home-path');
    const urlA = 'https://example.com/team/hub-a.git';
    const urlB = 'https://example.com/other/hub-b.git';
    const dirA = hubCacheDir(home, urlA);
    const dirB = hubCacheDir(home, urlB);
    expect(dirA).not.toBe(dirB);
    expect(dirA).toContain(join('.manage-skills', 'cache', 'hub'));
    expect(dirB).toContain(join('.manage-skills', 'cache', 'hub'));

    const local = join(workDir, 'local-hub');
    expect(hubCacheDir(home, local)).toBe(join(home, '.manage-skills', 'cache', 'hub'));
    expect(hubCacheDir(home, '--upload-pack=evil')).toBe(
      join(home, '.manage-skills', 'cache', 'hub'),
    );
  }, 30_000);

  it('sync 远程 hub 解析到独立缓存并保持只读保护', async () => {
    const { lines } = captureLog();
    const home = join(workDir, 'home-remote');
    useHome(home);
    await writeIndex(home);
    await fsp.mkdir(join(home, '.claude', 'skills'), { recursive: true });

    const repoA = await makeHubRepo(join(workDir, 'remote-a'), 'remote-a', 'A 正文');
    const repoB = await makeHubRepo(join(workDir, 'remote-b'), 'remote-b', 'B 正文');
    const urlA = repoA;
    const urlB = repoB;
    expect(hubCacheDir(home, urlA)).not.toBe(hubCacheDir(home, urlB));

    expect(
      await runSyncPlan({ hub: urlA, direction: 'push', target: 'claude-code', json: true }),
    ).toBe(0);
    const planA = JSON.parse(lines[lines.length - 1]!) as { plan: SyncPlan };
    expect(planA.plan.hubRoot).toBe(hubCacheDir(home, urlA));
    expect(new Set(planA.plan.items.map((item) => item.skillName))).toEqual(new Set(['remote-a']));
    expect(await fsp.stat(join(hubCacheDir(home, urlA), 'kept', 'remote-a', 'SKILL.md'))).toBeTruthy();

    expect(
      await runSyncPlan({ hub: urlB, direction: 'push', target: 'claude-code', json: true }),
    ).toBe(0);
    const planB = JSON.parse(lines[lines.length - 1]!) as { plan: SyncPlan };
    expect(planB.plan.hubRoot).toBe(hubCacheDir(home, urlB));
    expect(new Set(planB.plan.items.map((item) => item.skillName))).toEqual(new Set(['remote-b']));

    // 远程缓存根只读：pull 回收不会写入缓存目录
    await writeIndex(home, [
      {
        id: 'claude:global:local-only',
        instanceId: 'claude:global',
        agent: 'claude-code',
        root: join(home, '.claude', 'skills'),
        path: join(home, '.claude', 'skills', 'local-only', 'SKILL.md'),
        relativePath: 'local-only/SKILL.md',
        hash: 'a'.repeat(64),
        size: 10,
        mtimeMs: 1000,
        frontmatter: { name: 'local-only' },
        status: 'ok',
      },
    ]);
    expect(
      await runSyncPlan({ hub: urlA, direction: 'pull', target: 'claude-code', json: true }),
    ).toBe(0);
    const pullPlan = JSON.parse(lines[lines.length - 1]!) as { plan: SyncPlan };
    expect(pullPlan.plan.hubRoot).toBe(hubCacheDir(home, urlA));
    expect(pullPlan.plan.items.some((item) => item.targetPath.startsWith(hubCacheDir(home, urlA)))).toBe(
      false,
    );
  }, 60_000);

  it('sync 本地 hub 直接使用原路径，不创建远程缓存目录', async () => {
    captureLog();
    const home = join(workDir, 'home-local');
    useHome(home);
    const spokeRoot = join(home, '.claude', 'skills');
    await fsp.mkdir(spokeRoot, { recursive: true });
    const localHub = join(workDir, 'local-hub');
    await fsp.mkdir(join(localHub, 'kept'), { recursive: true });
    const skillPath = join(spokeRoot, 'local-only', 'SKILL.md');
    await fsp.mkdir(join(spokeRoot, 'local-only'), { recursive: true });
    const text = `---\nname: local-only\ndescription: local-only\n---\n\n正文\n`;
    await fsp.writeFile(skillPath, text, 'utf8');
    await writeIndex(home, [
      {
        id: 'claude:global:local-only',
        instanceId: 'claude:global',
        agent: 'claude-code',
        root: spokeRoot,
        path: skillPath,
        relativePath: 'local-only/SKILL.md',
        hash: 'a'.repeat(64),
        size: text.length,
        mtimeMs: 1000,
        frontmatter: { name: 'local-only' },
        status: 'ok',
      },
    ]);

    expect(await runSyncPlan({ hub: localHub, direction: 'pull', json: true })).toBe(0);
    const plan = await latestPlan(home);
    expect(plan.hubRoot).toBe(localHub);
    expect(plan.items).toHaveLength(1);
    expect(plan.items[0]?.targetPath).toBe(join(localHub, 'kept', 'local-only', 'SKILL.md'));
    await expect(fsp.stat(join(home, '.manage-skills', 'cache', 'hub'))).rejects.toThrow();
  }, 30_000);

  it('sync 拒绝非法远程地址且不创建缓存', async () => {
    const home = join(workDir, 'home-invalid');
    useHome(home);
    await writeIndex(home);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(runSyncPlan({ hub: '--upload-pack=evil', direction: 'pull' })).rejects.toThrow(
      '不是合法的远程 hub 地址',
    );
    await expect(
      runSyncPlan({ hub: 'foo://host/repo', direction: 'pull' }),
    ).rejects.toThrow('不是合法的远程 hub 地址');
    await expect(fsp.stat(join(home, '.manage-skills', 'cache', 'hub'))).rejects.toThrow();
  }, 30_000);
});
