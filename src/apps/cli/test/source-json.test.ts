import { execFile } from 'node:child_process';
import { promises as fsp } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { sourceIdFor } from '@manage-skills/core';
import { runSource } from '../src/commands/source.js';

const run = promisify(execFile);

async function git(args: string[], cwd?: string): Promise<string> {
  const { stdout } = await run('git', args, { cwd });
  return stdout;
}

let workDir = '';
let repo = '';
let previousHome = '';
let previousUserProfile = '';

async function commitRepo(body: string, message: string): Promise<void> {
  await fsp.writeFile(
    join(repo, 'skills', 'alpha', 'SKILL.md'),
    `---\nname: alpha\ndescription: alpha\n---\n\n${body}\n`,
    'utf8',
  );
  await git(['-c', 'user.name=test', '-c', 'user.email=test@example.com', 'add', '.'], repo);
  await git(
    ['-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-m', message],
    repo,
  );
}

function captureConsole(): { stdout: string[]; stderr: string[] } {
  const stdout: string[] = [];
  const stderr: string[] = [];
  vi.spyOn(console, 'log').mockImplementation((...args) => {
    stdout.push(args.map(String).join(' '));
  });
  vi.spyOn(console, 'error').mockImplementation((...args) => {
    stderr.push(args.map(String).join(' '));
  });
  return { stdout, stderr };
}

function parseSingleJson(stdout: string[]): Record<string, unknown> {
  expect(stdout).toHaveLength(1);
  return JSON.parse(stdout[0]!) as Record<string, unknown>;
}

beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), 'manage-skills-cli-source-json-'));
  repo = join(workDir, 'repo');
  await fsp.mkdir(join(repo, 'skills', 'alpha'), { recursive: true });
  await git(['init'], repo);
  await commitRepo('v1', 'init');

  previousHome = process.env['USERPROFILE'] ?? '';
  previousUserProfile = process.env['HOME'] ?? '';
  process.env['USERPROFILE'] = join(workDir, 'home');
  process.env['HOME'] = join(workDir, 'home');
  await fsp.mkdir(join(workDir, 'home'), { recursive: true });
}, 60_000);

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  if (previousHome) process.env['USERPROFILE'] = previousHome;
  else delete process.env['USERPROFILE'];
  if (previousUserProfile) process.env['HOME'] = previousUserProfile;
  else delete process.env['HOME'];
  await rm(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}, 60_000);

describe('CLI source --json', () => {
  it('各子命令的 stdout 均为结构化 JSON，默认输出保持人类可读', async () => {
    const { stdout, stderr } = captureConsole();
    const url = pathToFileURL(repo).href;
    const id = sourceIdFor(url);

    expect(await runSource({ action: 'list' })).toBe(0);
    expect(stdout[0]).toContain('尚未配置源仓库');
    stdout.length = 0;

    expect(await runSource({ action: 'list', json: true })).toBe(0);
    expect(JSON.parse(stdout[0]!)).toEqual([]);
    stdout.length = 0;

    expect(
      await runSource({ action: 'add', target: url, confirm: true, json: true }),
    ).toBe(0);
    const added = parseSingleJson(stdout);
    expect(added).toMatchObject({
      ok: true,
      action: 'add',
      id,
      sourceId: id,
      url,
      confirmed: true,
      status: 'confirmed',
      skills: 1,
      skillCount: 1,
    });
    expect(stderr).toEqual([]);
    stdout.length = 0;

    expect(await runSource({ action: 'list', json: true })).toBe(0);
    const listed = JSON.parse(stdout[0]!) as Array<Record<string, unknown>>;
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ id, url, confirmed: true, status: 'confirmed' });
    stdout.length = 0;

    await commitRepo('v2', 'v2');
    expect(await runSource({ action: 'pull', target: id, json: true })).toBe(0);
    const pulled = parseSingleJson(stdout);
    expect(pulled).toMatchObject({ ok: true, action: 'pull', failed: 0, total: 1 });
    const results = pulled['results'] as Array<Record<string, unknown>>;
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ ok: true, action: 'pull', id, skillCount: 1 });
    expect(stderr).toEqual([]);
    stdout.length = 0;

    expect(await runSource({ action: 'review', target: id, json: true })).toBe(0);
    const preview = parseSingleJson(stdout);
    expect(preview).toMatchObject({ ok: true, action: 'review', applied: false, updated: 0 });
    expect(Array.isArray(preview['changes'])).toBe(true);
    expect((preview['changes'] as unknown[]).length).toBeGreaterThan(0);
    stdout.length = 0;

    expect(
      await runSource({ action: 'review', target: id, confirm: true, json: true }),
    ).toBe(0);
    const reviewed = parseSingleJson(stdout);
    expect(reviewed).toMatchObject({ ok: true, action: 'review', applied: true, updated: 1 });
    stdout.length = 0;

    expect(await runSource({ action: 'review', target: id, json: true })).toBe(0);
    const emptyReview = parseSingleJson(stdout);
    expect(emptyReview).toMatchObject({ ok: true, action: 'review', changes: [], applied: false });
    stdout.length = 0;

    expect(await runSource({ action: 'remove', target: id, json: true })).toBe(0);
    expect(parseSingleJson(stdout)).toMatchObject({
      ok: true,
      action: 'remove',
      id,
      sourceId: id,
      removed: true,
    });
    expect(stderr).toEqual([]);
  }, 60_000);

  it('错误同样以 JSON 输出到 stdout 且不混入人类日志', async () => {
    const { stdout, stderr } = captureConsole();

    expect(
      await runSource({ action: 'add', target: '--upload-pack=evil', json: true }),
    ).toBe(1);
    const badUrl = parseSingleJson(stdout);
    expect(badUrl['ok']).toBe(false);
    expect(String(badUrl['error'])).toContain('不是合法的 git 地址');
    stdout.length = 0;

    expect(
      await runSource({ action: 'review', target: 'missing-source', json: true }),
    ).toBe(1);
    expect(parseSingleJson(stdout)['ok']).toBe(false);
    stdout.length = 0;

    expect(await runSource({ action: 'unknown', json: true })).toBe(1);
    expect(parseSingleJson(stdout)['ok']).toBe(false);
    expect(stderr).toEqual([]);
  }, 30_000);
});
