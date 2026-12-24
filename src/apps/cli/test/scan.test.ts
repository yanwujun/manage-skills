import { promises as fsp } from 'node:fs';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  loadIndex,
  saveIndex,
  type ManageSkillsIndex,
  type SkillRecord,
} from '@manage-skills/core';
import { runScan } from '../src/commands/scan.js';
import { createNodeFs } from '../src/io/node-fs.js';
import { indexPath } from '../src/io/paths.js';

const fs = createNodeFs();
let workDir = '';
let previousHome = '';
let previousUserProfile = '';

function useHome(home: string): void {
  process.env['HOME'] = home;
  process.env['USERPROFILE'] = home;
}

function staleRecord(home: string): SkillRecord {
  return {
    id: 'claude:gone/SKILL.md',
    instanceId: 'claude',
    agent: 'claude-code',
    root: join(home, '.claude', 'skills'),
    path: join(home, '.claude', 'skills', 'gone', 'SKILL.md'),
    relativePath: 'gone/SKILL.md',
    hash: 'old',
    size: 10,
    mtimeMs: 1000,
    frontmatter: { name: 'gone' },
    status: 'ok',
    stale: true,
  };
}

async function setupHome(name: string): Promise<{ home: string; cwd: string }> {
  const home = join(workDir, name);
  const cwd = join(workDir, `${name}-project`);
  await mkdir(join(home, '.claude', 'skills', 'foo'), { recursive: true });
  await mkdir(cwd, { recursive: true });
  await writeFile(
    join(home, '.claude', 'skills', 'foo', 'SKILL.md'),
    '---\nname: foo\ndescription: foo skill\n---\nbody\n',
    'utf8',
  );
  useHome(home);
  const index: ManageSkillsIndex = {
    schemaVersion: 2,
    generatedAt: '2026-01-01T00:00:00.000Z',
    skills: [staleRecord(home)],
  };
  await saveIndex(fs, indexPath(home), index);
  return { home, cwd };
}

beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), 'manage-skills-cli-scan-'));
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
});

describe('CLI scan stale 清理', () => {
  it('默认保留 stale 记录；--prune-stale 清理并输出计数', async () => {
    const first = await setupHome('home-keep');
    const logs: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...args) => {
      logs.push(args.map(String).join(' '));
    });
    expect(await runScan({ cwd: first.cwd, json: true })).toBe(0);
    const kept = await loadIndex(fs, indexPath(first.home));
    expect(kept.index?.skills.some((item) => item.stale)).toBe(true);
    const keepSummary = JSON.parse(logs.join('\n')) as { stale: number; stalePruned: number };
    expect(keepSummary).toMatchObject({ stale: 1, stalePruned: 0 });

    const second = await setupHome('home-prune');
    logs.length = 0;
    expect(await runScan({ cwd: second.cwd, json: true, pruneStale: true })).toBe(0);
    const pruned = await loadIndex(fs, indexPath(second.home));
    expect(pruned.index?.skills.some((item) => item.stale)).toBe(false);
    expect(pruned.index?.skills.some((item) => item.path.includes(`${join('foo', 'SKILL.md')}`))).toBe(
      true,
    );
    const pruneSummary = JSON.parse(logs.join('\n')) as { stale: number; stalePruned: number };
    expect(pruneSummary).toMatchObject({ stale: 0, stalePruned: 1 });
  });

  it('清理后文件系统仍可正常访问索引', async () => {
    const ctx = await setupHome('home-prune-2');
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    expect(await runScan({ cwd: ctx.cwd, pruneStale: true })).toBe(0);
    expect((await fsp.stat(indexPath(ctx.home))).isFile()).toBe(true);
  });
});
