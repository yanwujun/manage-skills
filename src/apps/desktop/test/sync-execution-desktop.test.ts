import { describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sha256Hex, utf8Encode, type SkillRecord } from '@manage-skills/core';
import { buildSyncQueue } from '../src/features/sync/queue';
import {
  executeSyncQueue,
  type SyncFsDeps,
} from '../src/features/sync/execute';
import { createNodeDeps } from './helpers/node-sync-deps';

function record(
  path: string,
  name: string,
  hash: string,
  root = path.replace(/[\\/]SKILL\.md$/, ''),
  overrides: Partial<SkillRecord> = {},
): SkillRecord {
  return {
    id: `claude:${path}`,
    instanceId: 'claude',
    agent: 'claude-code',
    root,
    path,
    relativePath: `${name}/SKILL.md`,
    hash,
    size: 10,
    mtimeMs: 1,
    frontmatter: { name },
    status: 'ok',
    ...overrides,
  };
}

async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'msk-desktop-sync-'));
  const manageDir = join(root, '.manage-skills');
  const sourcePath = join(root, 'skills', 'src', 'demo', 'SKILL.md');
  const targetPath = join(root, 'skills', 'dst', 'demo', 'SKILL.md');
  await mkdir(join(root, 'skills', 'src', 'demo'), { recursive: true });
  await mkdir(join(root, 'skills', 'dst', 'demo'), { recursive: true });
  const sourceText = '---\nname: demo\n---\n新正文\n';
  const targetText = '---\nname: demo\n---\n旧正文\n';
  await writeFile(sourcePath, sourceText, 'utf8');
  await writeFile(targetPath, targetText, 'utf8');
  const source = record(
    sourcePath,
    'demo',
    sha256Hex(utf8Encode(sourceText)),
    join(root, 'skills', 'src'),
    { instanceId: 'src' },
  );
  const target = record(
    targetPath,
    'demo',
    sha256Hex(utf8Encode(targetText)),
    join(root, 'skills', 'dst'),
    { instanceId: 'dst' },
  );
  return { root, manageDir, sourcePath, targetPath, sourceText, targetText, source, target };
}

describe('桌面端同步执行安全门禁', () => {
  it('正常更新：记录备份 hash、写入新内容并释放锁', async () => {
    const ctx = await setup();
    try {
      const queue = buildSyncQueue([ctx.source, ctx.target], { demo: ctx.sourcePath });
      const outcome = await executeSyncQueue(queue, () => undefined, createNodeDeps(ctx.manageDir));

      expect(outcome.summary).toMatchObject({ updated: 1, failed: 0, skipped: 0 });
      expect(await readFile(ctx.targetPath, 'utf8')).toBe(ctx.sourceText);
      const manifest = JSON.parse(
        await readFile(join(outcome.backupDir, 'manifest.json'), 'utf8'),
      ) as { entries: Array<{ backupPath: string; hash: string }> };
      expect(manifest.entries[0]?.hash).toBe(sha256Hex(utf8Encode(ctx.targetText)));
      expect(await readFile(manifest.entries[0]!.backupPath, 'utf8')).toBe(ctx.targetText);
      await expect(stat(join(ctx.manageDir, 'backups', '.lock'))).rejects.toThrow();
    } finally {
      await rm(ctx.root, { recursive: true, force: true });
    }
  });

  it('计划后来源文件被修改：跳过且不覆盖目标', async () => {
    const ctx = await setup();
    try {
      const queue = buildSyncQueue([ctx.source, ctx.target], { demo: ctx.sourcePath });
      await writeFile(ctx.sourcePath, '被外部改动', 'utf8');

      const outcome = await executeSyncQueue(queue, () => undefined, createNodeDeps(ctx.manageDir));
      expect(outcome.summary).toMatchObject({ updated: 0, skipped: 1, failed: 0 });
      expect(outcome.results[0]?.reason).toContain('来源文件在计划后被修改');
      expect(await readFile(ctx.targetPath, 'utf8')).toBe(ctx.targetText);
    } finally {
      await rm(ctx.root, { recursive: true, force: true });
    }
  });

  it('计划后目标文件被修改：跳过且不覆盖目标', async () => {
    const ctx = await setup();
    try {
      const queue = buildSyncQueue([ctx.source, ctx.target], { demo: ctx.sourcePath });
      await writeFile(ctx.targetPath, '目标被外部改动', 'utf8');

      const outcome = await executeSyncQueue(queue, () => undefined, createNodeDeps(ctx.manageDir));
      expect(outcome.summary).toMatchObject({ updated: 0, skipped: 1, failed: 0 });
      expect(outcome.results[0]?.reason).toContain('目标文件在计划后被修改');
      expect(await readFile(ctx.targetPath, 'utf8')).toBe('目标被外部改动');
    } finally {
      await rm(ctx.root, { recursive: true, force: true });
    }
  });

  it('计划条目缺失 targetHash 时失败关闭，不覆盖也不备份', async () => {
    const ctx = await setup();
    try {
      const queue = buildSyncQueue([ctx.source, ctx.target], { demo: ctx.sourcePath });
      delete (queue[0] as unknown as Record<string, unknown>)['targetHash'];
      const outcome = await executeSyncQueue(queue, () => undefined, createNodeDeps(ctx.manageDir));
      expect(outcome.summary.failed).toBe(1);
      expect(outcome.results[0]?.reason).toContain('targetHash');
      expect(await readFile(ctx.targetPath, 'utf8')).toBe(ctx.targetText);
      await expect(stat(join(outcome.backupDir, 'manifest.json'))).rejects.toThrow();
    } finally {
      await rm(ctx.root, { recursive: true, force: true });
    }
  });

  it('目标已存在但 targetHash 为 null 时跳过，不覆盖', async () => {
    const ctx = await setup();
    try {
      const queue = buildSyncQueue([ctx.source, ctx.target], { demo: ctx.sourcePath });
      queue[0]!.targetHash = null;
      const outcome = await executeSyncQueue(queue, () => undefined, createNodeDeps(ctx.manageDir));
      expect(outcome.summary).toMatchObject({ updated: 0, skipped: 1, failed: 0 });
      expect(outcome.results[0]?.reason).toContain('计划后出现');
      expect(await readFile(ctx.targetPath, 'utf8')).toBe(ctx.targetText);
    } finally {
      await rm(ctx.root, { recursive: true, force: true });
    }
  });

  it('目标已是最新时跳过且不产生备份', async () => {
    const ctx = await setup();
    try {
      const queue = buildSyncQueue([ctx.source, ctx.target], { demo: ctx.sourcePath });
      await writeFile(ctx.targetPath, ctx.sourceText, 'utf8');

      const outcome = await executeSyncQueue(queue, () => undefined, createNodeDeps(ctx.manageDir));
      expect(outcome.summary).toMatchObject({ updated: 0, skipped: 1, failed: 0 });
      expect(outcome.results[0]?.reason).toBe('目标已是最新');
      await expect(stat(join(outcome.backupDir, 'manifest.json'))).rejects.toThrow();
    } finally {
      await rm(ctx.root, { recursive: true, force: true });
    }
  });

  it('已有 .lock 时拒绝整批执行且不覆盖锁或目标', async () => {
    const ctx = await setup();
    try {
      const queue = buildSyncQueue([ctx.source, ctx.target], { demo: ctx.sourcePath });
      const lockPath = join(ctx.manageDir, 'backups', '.lock');
      await mkdir(join(ctx.manageDir, 'backups'), { recursive: true });
      await writeFile(lockPath, 'busy-lock', 'utf8');

      await expect(
        executeSyncQueue(queue, () => undefined, createNodeDeps(ctx.manageDir)),
      ).rejects.toThrow('已有同步任务在执行');
      expect(await readFile(lockPath, 'utf8')).toBe('busy-lock');
      expect(await readFile(ctx.targetPath, 'utf8')).toBe(ctx.targetText);
    } finally {
      await rm(ctx.root, { recursive: true, force: true });
    }
  });

  it('目标是符号链接时拒绝覆盖并释放锁', async () => {
    const ctx = await setup();
    try {
      const queue = buildSyncQueue([ctx.source, ctx.target], { demo: ctx.sourcePath });
      const base = createNodeDeps(ctx.manageDir);
      const deps: SyncFsDeps = {
        ...base,
        async statPath(path) {
          if (path === ctx.targetPath) {
            return { size: 10, mtimeMs: 1, isFile: false, isSymbolicLink: true };
          }
          return base.statPath(path);
        },
      };

      const outcome = await executeSyncQueue(queue, () => undefined, deps);
      expect(outcome.summary.failed).toBe(1);
      expect(outcome.results[0]?.reason).toBe('目标是符号链接，拒绝覆盖');
      expect(await readFile(ctx.targetPath, 'utf8')).toBe(ctx.targetText);
      await expect(stat(join(ctx.manageDir, 'backups', '.lock'))).rejects.toThrow();
    } finally {
      await rm(ctx.root, { recursive: true, force: true });
    }
  });

  it('目标不在目标根目录内时拒绝执行', async () => {
    const ctx = await setup();
    try {
      const badTarget = record(
        ctx.targetPath,
        'demo',
        ctx.target.hash,
        join(ctx.root, 'other-root'),
        { instanceId: 'dst' },
      );
      const queue = buildSyncQueue([ctx.source, badTarget], { demo: ctx.sourcePath });

      const outcome = await executeSyncQueue(queue, () => undefined, createNodeDeps(ctx.manageDir));
      expect(outcome.summary.failed).toBe(1);
      expect(outcome.results[0]?.reason).toContain('目标路径不在目标根目录内');
      expect(await readFile(ctx.targetPath, 'utf8')).toBe(ctx.targetText);
    } finally {
      await rm(ctx.root, { recursive: true, force: true });
    }
  });

  it('目标位于只读源缓存时拒绝执行', async () => {
    const ctx = await setup();
    try {
      const cacheRoot = join(ctx.manageDir, 'cache', 'sources', 'src-a');
      const cacheTargetPath = join(cacheRoot, 'SKILL.md');
      await mkdir(cacheRoot, { recursive: true });
      await writeFile(cacheTargetPath, '源缓存内容', 'utf8');
      const cacheTarget = record(cacheTargetPath, 'demo', sha256Hex(utf8Encode('源缓存内容')), cacheRoot, {
        instanceId: 'cache',
      });
      const queue = buildSyncQueue([ctx.source, cacheTarget], { demo: ctx.sourcePath });

      const outcome = await executeSyncQueue(queue, () => undefined, createNodeDeps(ctx.manageDir));
      expect(outcome.summary.failed).toBe(1);
      expect(outcome.results[0]?.reason).toBe('目标位于只读源缓存，拒绝写入');
      expect(await readFile(cacheTargetPath, 'utf8')).toBe('源缓存内容');
    } finally {
      await rm(ctx.root, { recursive: true, force: true });
    }
  });
});
