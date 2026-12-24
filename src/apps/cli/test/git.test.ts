import { execFile } from 'node:child_process';
import { promises as fsp } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createGitRunner } from '../src/io/git.js';

const run = promisify(execFile);

async function git(args: string[], cwd?: string): Promise<string> {
  const { stdout } = await run('git', args, { cwd });
  return stdout;
}

let workDir = '';
let repo = '';

beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), 'manage-skills-cli-git-'));
  repo = join(workDir, 'repo');
  await fsp.mkdir(join(repo, 'alpha'), { recursive: true });
  await fsp.writeFile(join(repo, 'alpha', 'SKILL.md'), 'v1', 'utf8');
  await git(['init'], repo);
  await git(['-c', 'user.name=test', '-c', 'user.email=test@example.com', 'add', '.'], repo);
  await git(
    ['-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-m', 'init'],
    repo,
  );
  await fsp.writeFile(join(repo, 'alpha', 'SKILL.md'), 'v2', 'utf8');
  await git(['-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-am', 'update'], repo);
}, 60_000);

afterAll(async () => {
  await rm(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}, 60_000);

describe('CLI git runner', () => {
  it('完整克隆后可读取 HEAD 并比较两个 commit 的文件差异', async () => {
    const runner = createGitRunner();
    const cache = join(workDir, 'cache');
    await runner.clone(pathToFileURL(repo).href, cache);

    const head = await runner.head(cache);
    expect(head).toMatch(/^[0-9a-f]{40}$/);

    const parent = (await git(['rev-parse', 'HEAD^'], repo)).trim();
    const changed = await runner.diffNames(cache, parent, head);
    expect(changed).toContain('alpha/SKILL.md');
  }, 60_000);

  it('非法 git 地址在启动 git 前被拒且不创建目标目录', async () => {
    const runner = createGitRunner();
    const badUrls = ['--upload-pack=x', 'ext::sh -c id', 'foo://host/x', ''];
    for (const [index, bad] of badUrls.entries()) {
      const target = join(workDir, `bad-cache-${index}`);
      await expect(runner.clone(bad, target)).rejects.toThrow('不是合法的 git 地址');
      await expect(fsp.stat(target)).rejects.toThrow();
    }
  });

  it('非法 revision 在启动 git 前被拒', async () => {
    const runner = createGitRunner();
    const missingDir = join(workDir, 'missing-repo');
    const badRevs = ['--output=/tmp/x', '-p', 'HEAD 1', 'HEAD\nX', ''];
    for (const bad of badRevs) {
      await expect(runner.diffNames(missingDir, bad, 'HEAD')).rejects.toThrow(
        '不是合法的 git revision',
      );
      await expect(runner.diffNames(missingDir, 'HEAD', bad)).rejects.toThrow(
        '不是合法的 git revision',
      );
    }
  });

  it('pull --ff-only 更新到最新', async () => {
    const runner = createGitRunner();
    const cache = join(workDir, 'cache-pull');
    await runner.clone(pathToFileURL(repo).href, cache);

    await fsp.writeFile(join(repo, 'alpha', 'SKILL.md'), 'v3', 'utf8');
    await git(
      ['-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-am', 'v3'],
      repo,
    );

    await runner.pull(cache);
    const content = await fsp.readFile(join(cache, 'alpha', 'SKILL.md'), 'utf8');
    expect(content).toBe('v3');
  }, 60_000);
});