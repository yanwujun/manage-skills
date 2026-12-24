import { execFile } from 'node:child_process';
import { promises as fsp } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isRemoteHub, resolveHub, scanHub, type GitRunner } from '../src/index.js';
import { createNodeFs } from './helpers/node-fs.js';

const run = promisify(execFile);

async function git(args: string[], cwd?: string): Promise<string> {
  const { stdout } = await run('git', args, { cwd });
  return stdout;
}

const gitRunner: GitRunner = {
  async clone(url, targetDir) {
    await git(['clone', url, targetDir]);
  },
  async pull(dir) {
    await git(['-C', dir, 'pull']);
  },
};

let workDir = '';
let bareRepo = '';

beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), 'manage-skills-hub-'));

  const source = join(workDir, 'source');
  await fsp.mkdir(join(source, 'alpha'), { recursive: true });
  await fsp.writeFile(
    join(source, 'alpha', 'SKILL.md'),
    '---\nname: alpha\ndescription: 远程 hub 技能\n---\n\n正文\n',
    'utf8',
  );

  await git(['init'], source);
  await git(['-c', 'user.name=test', '-c', 'user.email=test@example.com', 'add', '.'], source);
  await git(
    ['-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-m', 'init'],
    source,
  );

  bareRepo = join(workDir, 'hub.git');
  await git(['clone', '--bare', source, bareRepo]);
}, 60_000);

afterAll(async () => {
  await rm(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}, 60_000);

describe('远程 hub 访问', () => {
  it('经 git clone 到缓存目录后可扫描', async () => {
    const cacheDir = join(workDir, 'cache');
    const result = await resolveHub(createNodeFs(), pathToFileURL(bareRepo).href, {
      cacheDir,
      git: gitRunner,
    });

    expect(result.cloned).toBe(true);
    expect(result.root).toBe(cacheDir);

    const hub = await scanHub(createNodeFs(), result.root);
    expect(hub.skills.map((skill) => skill.name)).toEqual(['alpha']);
  }, 60_000);

  it('仓库不可达时明确报错', async () => {
    const cacheDir = join(workDir, 'cache-fail');
    await expect(
      resolveHub(createNodeFs(), pathToFileURL(join(workDir, 'missing.git')).href, {
        cacheDir,
        git: gitRunner,
      }),
    ).rejects.toThrow('无法访问 hub 仓库');
  }, 60_000);

  it('本地路径不触发 git', async () => {
    const result = await resolveHub(createNodeFs(), workDir, { cacheDir: join(workDir, 'x') });
    expect(result.cloned).toBe(false);
    expect(result.root).toBe(workDir);
  });

  it('非法远程地址不判定为远程 hub', () => {
    expect(isRemoteHub('ext::sh -c id')).toBe(false);
    expect(isRemoteHub('foo://host/repo')).toBe(false);
    expect(isRemoteHub('--upload-pack=x')).toBe(false);
    expect(isRemoteHub('https://github.com/you/skills.git')).toBe(true);
    expect(isRemoteHub('git@github.com:you/skills.git')).toBe(true);
    expect(isRemoteHub(pathToFileURL(bareRepo).href)).toBe(true);
  });

  it('真实文件系统不跟随符号链接技能目录', async (ctx) => {
    const dir = await mkdtemp(join(workDir, 'symlink-'));
    try {
      const hub = join(dir, 'hub');
      const outside = join(dir, 'outside');
      await fsp.mkdir(join(hub, 'real'), { recursive: true });
      await fsp.mkdir(outside, { recursive: true });
      await fsp.writeFile(
        join(hub, 'real', 'SKILL.md'),
        '---\nname: real\ndescription: 真实技能\n---\n\n正文\n',
        'utf8',
      );
      await fsp.writeFile(
        join(outside, 'SKILL.md'),
        '---\nname: outside\ndescription: 外部技能\n---\n\n正文\n',
        'utf8',
      );
      try {
        await fsp.symlink(outside, join(hub, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
      } catch {
        ctx.skip();
        return;
      }

      const result = await scanHub(createNodeFs(), hub);
      expect(result.skills.map((skill) => skill.name)).toEqual(['real']);
      expect(result.invalid).toEqual([]);
    } finally {
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  });

  it('非法 hub 地址按本地目录报错且不调用 git', async () => {
    let calls = 0;
    const spyGit: GitRunner = {
      async clone() {
        calls += 1;
        throw new Error('不应调用 git clone');
      },
      async pull() {
        calls += 1;
        throw new Error('不应调用 git pull');
      },
    };
    for (const bad of ['ext::sh -c id', 'foo://host/repo', '--upload-pack=x']) {
      await expect(
        resolveHub(createNodeFs(), bad, {
          cacheDir: join(workDir, 'cache-bad'),
          git: spyGit,
        }),
      ).rejects.toThrow('hub 目录不存在');
    }
    expect(calls).toBe(0);
  });
});