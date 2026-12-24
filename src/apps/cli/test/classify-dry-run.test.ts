import { promises as fsp } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  saveIndex,
  sha256Hex,
  utf8Encode,
  type ManageSkillsIndex,
  type SkillRecord,
} from '@manage-skills/core';
import { runClassify } from '../src/commands/classify.js';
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

interface Fixture {
  home: string;
  idxPath: string;
  skillPath: string;
  original: string;
}

async function createFixture(name: string): Promise<Fixture> {
  const home = join(workDir, name);
  useHome(home);
  const root = join(home, '.claude', 'skills');
  const skillPath = join(root, 'alpha', 'SKILL.md');
  const original = '---\nname: alpha\ndescription: alpha\n---\n\n正文\n';
  await fsp.mkdir(join(root, 'alpha'), { recursive: true });
  await fsp.writeFile(skillPath, original, 'utf8');
  const bytes = utf8Encode(original);
  const record: SkillRecord = {
    id: `claude:global:${skillPath}`,
    instanceId: 'claude:global',
    agent: 'claude-code',
    root,
    path: skillPath,
    relativePath: 'alpha/SKILL.md',
    hash: sha256Hex(bytes),
    size: bytes.length,
    mtimeMs: 1000,
    frontmatter: { name: 'alpha', description: 'alpha' },
    status: 'ok',
  };
  const index: ManageSkillsIndex = {
    schemaVersion: 2,
    generatedAt: '2026-12-24T00:00:00.000Z',
    skills: [record],
  };
  const idxPath = indexPath(home);
  await saveIndex(fs, idxPath, index);
  return { home, idxPath, skillPath, original };
}

beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), 'manage-skills-cli-classify-'));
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

describe('CLI classify --dry-run', () => {
  it('带 --write-frontmatter 预览时不改索引、源文件且不产生备份', async () => {
    const fixture = await createFixture('home-dry-frontmatter');
    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...args) => {
      lines.push(args.map(String).join('\n'));
    });
    const indexBefore = await fsp.readFile(fixture.idxPath);
    const sourceBefore = await fsp.readFile(fixture.skillPath);

    expect(
      await runClassify({
        target: 'alpha',
        category: 'ops',
        dryRun: true,
        writeFrontmatter: true,
      }),
    ).toBe(0);

    expect(await fsp.readFile(fixture.idxPath)).toEqual(indexBefore);
    expect(await fsp.readFile(fixture.skillPath)).toEqual(sourceBefore);
    await expect(fsp.stat(`${fixture.skillPath}.bak`)).rejects.toThrow();
    const output = lines.join('\n');
    expect(output).toContain('[dry-run] 将设置分类：alpha -> ops');
    expect(output).toContain('[dry-run] 将写入');
    expect(output).toContain('category: ops');
  }, 30_000);

  it('不带 --write-frontmatter 的 dry-run 同样不写盘', async () => {
    const fixture = await createFixture('home-dry-index-only');
    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...args) => {
      lines.push(args.map(String).join('\n'));
    });
    const indexBefore = await fsp.readFile(fixture.idxPath);
    const sourceBefore = await fsp.readFile(fixture.skillPath);

    expect(
      await runClassify({ target: 'alpha', category: 'ops', dryRun: true }),
    ).toBe(0);

    expect(await fsp.readFile(fixture.idxPath)).toEqual(indexBefore);
    expect(await fsp.readFile(fixture.skillPath)).toEqual(sourceBefore);
    await expect(fsp.stat(`${fixture.skillPath}.bak`)).rejects.toThrow();
    expect(lines.join('\n')).toContain('[dry-run] 将设置分类：alpha -> ops');
    expect(lines.join('\n')).not.toContain('将写入');
  }, 30_000);

  it('非 dry-run 保持原有写入行为', async () => {
    const fixture = await createFixture('home-real');
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const sourceBefore = await fsp.readFile(fixture.skillPath);

    expect(
      await runClassify({
        target: 'alpha',
        category: 'ops',
        writeFrontmatter: true,
      }),
    ).toBe(0);

    const indexText = await fsp.readFile(fixture.idxPath, 'utf8');
    expect(
      (JSON.parse(indexText) as { skills: Array<{ category?: { value?: string } }> }).skills[0]
        ?.category?.value,
    ).toBe('ops');
    const sourceText = await fsp.readFile(fixture.skillPath, 'utf8');
    expect(sourceText).toContain('category: ops');
    expect(sourceText).not.toBe(sourceBefore.toString('utf8'));
    expect(await fsp.readFile(`${fixture.skillPath}.bak`)).toEqual(sourceBefore);

    expect(await runClassify({ target: 'alpha', category: 'dev' })).toBe(0);
    expect(
      (
        JSON.parse(await fsp.readFile(fixture.idxPath, 'utf8')) as {
          skills: Array<{ category?: { value?: string } }>;
        }
      ).skills[0]?.category?.value,
    ).toBe('dev');
    expect(await fsp.readFile(fixture.skillPath, 'utf8')).toBe(sourceText);
  }, 30_000);
});
