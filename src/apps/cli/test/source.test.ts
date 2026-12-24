import { execFile } from 'node:child_process';
import { promises as fsp } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadIndex, sourceIdFor } from '@manage-skills/core';
import { runSource } from '../src/commands/source.js';

const run = promisify(execFile);

async function git(args: string[], cwd?: string): Promise<string> {
  const { stdout } = await run('git', args, { cwd });
  return stdout;
}

let workDir = '';
let repo = '';
let previousHome = '';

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

beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), 'manage-skills-cli-source-'));
  repo = join(workDir, 'repo');
  await fsp.mkdir(join(repo, 'skills', 'alpha'), { recursive: true });
  await git(['init'], repo);
  await commitRepo('v1', 'init');

  previousHome = process.env['USERPROFILE'] ?? '';
  process.env['USERPROFILE'] = join(workDir, 'home');
  process.env['HOME'] = join(workDir, 'home');
  await fsp.mkdir(join(workDir, 'home'), { recursive: true });
}, 60_000);

afterAll(async () => {
  if (previousHome) process.env['USERPROFILE'] = previousHome;
  else delete process.env['USERPROFILE'];
  await rm(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}, 60_000);

describe('CLI source 命令', () => {
  it('添加并确认源后进入索引', async () => {
    const url = pathToFileURL(repo).href;
    const code = await runSource({ action: 'add', target: url, confirm: true });
    expect(code).toBe(0);

    const index = await loadIndexFromHome();
    const skill = index.find((item) => item.sourceId);
    expect(skill?.origin).toBe('source');
    expect(skill?.unreviewed).toBe(false);
  }, 60_000);

  it('上游修改后拉取标未审，审阅确认后清零', async () => {
    const url = pathToFileURL(repo).href;
    const id = sourceIdFor(url);
    await commitRepo('v2', 'v2');

    expect(await runSource({ action: 'pull', target: id })).toBe(0);
    let skill = (await loadIndexFromHome()).find((item) => item.sourceId === id);
    expect(skill?.unreviewed).toBe(true);

    expect(await runSource({ action: 'review', target: id, confirm: true })).toBe(0);
    skill = (await loadIndexFromHome()).find((item) => item.sourceId === id);
    expect(skill?.unreviewed).toBe(false);
  }, 60_000);

  it('跳过审阅的技能保持未审', async () => {
    const url = pathToFileURL(repo).href;
    const id = sourceIdFor(url);
    await commitRepo('v3', 'v3');
    await runSource({ action: 'pull', target: id });

    expect(
      await runSource({ action: 'review', target: id, confirm: true, skip: ['skills/alpha'] }),
    ).toBe(0);
    const skill = (await loadIndexFromHome()).find((item) => item.sourceId === id);
    expect(skill?.unreviewed).toBe(true);
  }, 60_000);

  it('非法源地址返回失败且不写配置、不建缓存', async () => {
    const configFile = join(workDir, 'home', '.manage-skills', 'config.json');
    const cacheRoot = join(workDir, 'home', '.manage-skills', 'cache', 'sources');
    const before = await fsp.readFile(configFile, 'utf8').catch(() => null);
    const badUrls = ['--upload-pack=evil', 'ext::sh -c id', 'foo://host/repo'];
    for (const bad of badUrls) {
      expect(await runSource({ action: 'add', target: bad })).toBe(1);
      expect(await fsp.readFile(configFile, 'utf8').catch(() => null)).toBe(before);
      await expect(fsp.stat(join(cacheRoot, sourceIdFor(bad)))).rejects.toThrow();
    }
  }, 60_000);

  it('移除源后条目标记 stale', async () => {
    const url = pathToFileURL(repo).href;
    const id = sourceIdFor(url);
    expect(await runSource({ action: 'remove', target: id })).toBe(0);
    const skill = (await loadIndexFromHome()).find((item) => item.sourceId === id);
    expect(skill?.stale).toBe(true);
  });
});

async function loadIndexFromHome() {
  const fs = await import('../src/io/node-fs.js');
  const result = await loadIndex(fs.createNodeFs(), join(workDir, 'home', '.manage-skills', 'index.json'));
  return result.index?.skills ?? [];
}