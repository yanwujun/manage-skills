import { describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sha256Hex, utf8Encode, type SkillRecord } from '@manage-skills/core';
import {
  buildSyncQueue,
  failedQueueItems,
  selectionNamesToClear,
  summarizeQueue,
  toSyncPlan,
} from '../src/features/sync/queue';
import { executeSyncQueue } from '../src/features/sync/execute';
import { createNodeDeps } from './helpers/node-sync-deps';

const hashText = (text: string): string => sha256Hex(utf8Encode(text));
const hashBytes = (bytes: Uint8Array): string => sha256Hex(bytes);

function record(path: string, name: string, hash: string, agent: SkillRecord['agent'] = 'claude-code'): SkillRecord {
  return {
    id: `${agent}:${path}`,
    instanceId: agent,
    agent,
    root: path.replace(/[\\/]SKILL\.md$/, ''),
    path,
    relativePath: 'x/SKILL.md',
    hash,
    size: 10,
    mtimeMs: 1,
    frontmatter: { name },
    status: 'ok',
  };
}

describe('改名副本归档（队列构建，纯函数不写盘）', () => {
  it('为归档目标生成 archive 条目，且只针对 SKILL.md 单文件', () => {
    const keep = record('/s/pdf-helper/SKILL.md', 'pdf-helper', 'h1');
    const target = record('/s/pdf-extractor/SKILL.md', 'pdf-extractor', 'h2');
    const queue = buildSyncQueue([keep, target], {}, { [target.path]: keep.path });

    expect(queue).toHaveLength(1);
    expect(queue[0]).toMatchObject({
      action: 'archive',
      skillName: 'pdf-extractor',
      sourcePath: keep.path,
      targetPath: target.path,
      targetHash: 'h2',
      sourceRoot: '/s/pdf-helper',
      targetRoot: '/s/pdf-extractor',
    });
    expect(summarizeQueue(queue)).toEqual({ create: 0, update: 0, archive: 1, skip: 0 });
  });

  it('忽略无效意图：目标缺失、目标与保留相同', () => {
    const keep = record('/s/a/SKILL.md', 'a', 'h1');
    const queue = buildSyncQueue(
      [keep],
      {},
      { '/s/missing/SKILL.md': keep.path, [keep.path]: keep.path },
    );
    expect(queue).toHaveLength(0);
  });

  it('同一路径已有同步写入时不叠加归档', () => {
    const keep = { ...record('/s/demo/SKILL.md', 'demo', 'h1', 'claude-code'), instanceId: 'claude' };
    const other = { ...record('/s/other/SKILL.md', 'demo', 'h2', 'claude-code'), instanceId: 'cursor' };
    const queue = buildSyncQueue([keep, other], { demo: keep.path }, { [other.path]: keep.path });
    expect(queue.map((item) => item.action)).toEqual(['update']);
  });

  it('执行后需清理归档保留方的选边键（否则角标残留）', () => {
    const keep = record('/s/pdf-helper/SKILL.md', 'pdf-helper', 'h1');
    const target = record('/s/pdf-extractor/SKILL.md', 'pdf-extractor', 'h2');
    const selections = { 'pdf-helper': keep.path };
    const queue = buildSyncQueue([keep, target], selections, { [target.path]: keep.path });
    expect(selectionNamesToClear(queue, selections)).toEqual(expect.arrayContaining(['pdf-extractor', 'pdf-helper']));
  });

  it('失败条目保留在队列中：同名技能仍有未结算条目时不清理选边', () => {
    const keep = { ...record('/s/demo-claude/SKILL.md', 'demo', 'h1', 'claude-code'), instanceId: 'claude' };
    const cursorCopy = { ...record('/s/demo-cursor/SKILL.md', 'demo', 'h2', 'claude-code'), instanceId: 'cursor' };
    const codexCopy = { ...record('/s/demo-codex/SKILL.md', 'demo', 'h3', 'claude-code'), instanceId: 'codex' };
    const selections = { demo: keep.path };
    const queue = buildSyncQueue([keep, cursorCopy, codexCopy], selections);
    expect(queue).toHaveLength(2);

    const cursorItem = queue.find((item) => item.targetInstance === 'cursor');
    const codexItem = queue.find((item) => item.targetInstance === 'codex');
    const results = [
      { id: cursorItem!.id, status: 'updated' },
      { id: codexItem!.id, status: 'failed' },
    ];
    const remaining = failedQueueItems(queue, results);
    expect(remaining.map((item) => item.id)).toEqual([codexItem!.id]);
    // 仍有未结算的 demo 条目（codex 副本）：选边必须保留，否则返回队列后无法重试
    expect(selectionNamesToClear(queue, selections, remaining)).not.toContain('demo');
  });

  it('全部成功时清理同名选边；失败的归档条目不影响保留方以外的选边', () => {
    const keep = record('/s/pdf-helper/SKILL.md', 'pdf-helper', 'h1');
    const target = record('/s/pdf-extractor/SKILL.md', 'pdf-extractor', 'h2');
    const selections = { 'pdf-helper': keep.path };
    const queue = buildSyncQueue([keep, target], selections, { [target.path]: keep.path });

    // 全部成功：保留方选边与归档条目都应清理
    const allOk = failedQueueItems(queue, [{ id: queue[0]!.id, status: 'archived' }]);
    expect(allOk).toEqual([]);
    expect(selectionNamesToClear(queue, selections, allOk)).toEqual(expect.arrayContaining(['pdf-helper']));

    // 归档失败：归档条目留在队列，保留方的选边也必须保留以便重试
    const failed = failedQueueItems(queue, [{ id: queue[0]!.id, status: 'failed' }]);
    expect(failed).toHaveLength(1);
    expect(selectionNamesToClear(queue, selections, failed)).not.toContain('pdf-helper');
  });

  it('toSyncPlan 不把 archive 写入 core SyncPlan（归档由 manifest 单独记录）', () => {
    const keep = record('/s/a/SKILL.md', 'a', 'h1');
    const target = record('/s/b/SKILL.md', 'b', 'h2');
    const plan = toSyncPlan(buildSyncQueue([keep, target], {}, { [target.path]: keep.path }), '/hub', 'p1');
    expect(plan.items).toHaveLength(0);
    expect(plan.counts.total).toBe(0);
  });
});

describe('改名副本归档（执行与恢复，临时目录）', () => {
  it('先备份 SKILL.md 与 manifest，再移除该文件；附属文件与父目录保持不变，并可原样恢复', async () => {
    const root = await mkdtemp(join(tmpdir(), 'msk-archive-'));
    try {
      const manageDir = join(root, '.manage-skills');
      const keepPath = join(root, 'skills', 'pdf-helper', 'SKILL.md');
      const targetDir = join(root, 'skills', 'pdf-extractor');
      const targetPath = join(targetDir, 'SKILL.md');
      const siblingPath = join(targetDir, 'scripts', 'run.sh');
      const original = '---\nname: pdf-extractor\n---\n原始正文\n';

      await mkdir(join(root, 'skills', 'pdf-helper'), { recursive: true });
      await mkdir(join(targetDir, 'scripts'), { recursive: true });
      await writeFile(keepPath, '---\nname: pdf-helper\n---\n保留版本\n', 'utf8');
      await writeFile(targetPath, original, 'utf8');
      await writeFile(siblingPath, 'echo keep', 'utf8');

      const keep = record(keepPath, 'pdf-helper', hashText('---\nname: pdf-helper\n---\n保留版本\n'));
      const target = {
        ...record(targetPath, 'pdf-extractor', hashText(original)),
        instanceId: 'claude-code',
      };
      const queue = buildSyncQueue([keep, target], {}, { [targetPath]: keepPath });

      const outcome = await executeSyncQueue(queue, () => undefined, createNodeDeps(manageDir));

      expect(outcome.summary).toMatchObject({ archived: 1, failed: 0, updated: 0 });
      expect(outcome.results[0]?.status).toBe('archived');

      // SKILL.md 已移除，附属文件与父目录仍在
      await expect(stat(targetPath)).rejects.toThrow();
      expect(await readFile(siblingPath, 'utf8')).toBe('echo keep');
      expect((await stat(targetDir)).isDirectory()).toBe(true);

      // manifest 记录归档动作，备份内容与原文件一致
      const manifest = JSON.parse(await readFile(join(outcome.backupDir, 'manifest.json'), 'utf8')) as {
        entries: Array<{ action: string; originalPath: string; backupPath: string }>;
      };
      expect(manifest.entries).toHaveLength(1);
      const [entry] = manifest.entries;
      expect(entry).toMatchObject({ action: 'archive', originalPath: targetPath });
      expect(await readFile(entry!.backupPath, 'utf8')).toBe(original);

      // 一键恢复：备份写回原位置
      await writeFile(targetPath, await readFile(entry!.backupPath, 'utf8'), 'utf8');
      expect(await readFile(targetPath, 'utf8')).toBe(original);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('instanceId 含 `:` 与 `\\` 时备份文件名仍是合法的单段文件名（Windows 禁止这些字符）', async () => {
    const root = await mkdtemp(join(tmpdir(), 'msk-backup-name-'));
    try {
      const targetPath = join(root, 'skills', 'demo', 'SKILL.md');
      await mkdir(join(root, 'skills', 'demo'), { recursive: true });
      await writeFile(targetPath, 'old body', 'utf8');
      const source = record(join(root, 'skills', 'src', 'SKILL.md'), 'demo', hashText('new body'));
      await mkdir(join(root, 'skills', 'src'), { recursive: true });
      await writeFile(source.path, 'new body', 'utf8');
      const target = {
        ...record(targetPath, 'demo', hashText('old body')),
        instanceId: 'cursor:global:d:\\msk-sandbox\\home\\.cursor\\skills',
      };
      const queue = buildSyncQueue([source, target], { demo: source.path });

      const outcome = await executeSyncQueue(queue, () => undefined, createNodeDeps(join(root, '.manage-skills')));

      expect(outcome.summary).toMatchObject({ updated: 1, failed: 0 });
      const manifest = JSON.parse(await readFile(join(outcome.backupDir, 'manifest.json'), 'utf8')) as {
        entries: Array<{ backupPath: string }>;
      };
      const name = manifest.entries[0]!.backupPath.split(/[\\/]/).pop()!;
      expect(name).toMatch(/^[\p{L}\p{N}._-]+$/u);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('非 UTF-8 字节按原始字节备份并写入，不经过文本解码', async () => {
    const root = await mkdtemp(join(tmpdir(), 'msk-bytes-'));
    try {
      const sourcePath = join(root, 'skills', 'src', 'SKILL.md');
      const targetPath = join(root, 'skills', 'dst', 'SKILL.md');
      const sourceBytes = Buffer.from([0x2d, 0x2d, 0x2d, 0x0a, 0xff, 0xfe, 0x41, 0x0a]);
      const oldBytes = Buffer.from([0x2d, 0x2d, 0x2d, 0x0a, 0xc3, 0x28, 0x0a]);
      await mkdir(join(root, 'skills', 'src'), { recursive: true });
      await mkdir(join(root, 'skills', 'dst'), { recursive: true });
      await writeFile(sourcePath, sourceBytes);
      await writeFile(targetPath, oldBytes);
      const source = record(sourcePath, 'demo', hashBytes(sourceBytes));
      const target = record(targetPath, 'demo', hashBytes(oldBytes));
      const queue = buildSyncQueue([source, target], { demo: source.path });

      const outcome = await executeSyncQueue(queue, () => undefined, createNodeDeps(join(root, '.manage-skills')));

      expect(outcome.summary).toMatchObject({ updated: 1, failed: 0 });
      expect(Buffer.from(await readFile(targetPath))).toEqual(sourceBytes);
      const manifest = JSON.parse(await readFile(join(outcome.backupDir, 'manifest.json'), 'utf8')) as {
        entries: Array<{ backupPath: string }>;
      };
      expect(Buffer.from(await readFile(manifest.entries[0]!.backupPath))).toEqual(oldBytes);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('目标在预演与执行之间已消失时记为 skipped，不影响其它条目', async () => {
    const root = await mkdtemp(join(tmpdir(), 'msk-archive-missing-'));
    try {
      const keepPath = join(root, 'keep', 'SKILL.md');
      await mkdir(join(root, 'keep'), { recursive: true });
      await writeFile(keepPath, 'keep', 'utf8');
      const missingPath = join(root, 'gone', 'SKILL.md');

      const keep = record(keepPath, 'keep', hashText('keep'));
      const gone = record(missingPath, 'gone', 'hg');
      const queue = buildSyncQueue([keep, gone], {}, { [missingPath]: keepPath });

      const outcome = await executeSyncQueue(queue, () => undefined, createNodeDeps(join(root, '.manage-skills')));
      expect(outcome.results[0]).toMatchObject({ status: 'skipped' });
      expect(outcome.summary.archived).toBe(0);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe('store 归档意图与偏好载入', () => {
  it('archiveTarget / clearArchiveTargets 只改动指定路径', async () => {
    const { useUiStore } = await import('../src/store');
    useUiStore.setState({ archiveTargets: {} });
    useUiStore.getState().archiveTarget('/s/b/SKILL.md', '/s/a/SKILL.md');
    useUiStore.getState().archiveTarget('/s/c/SKILL.md', '/s/a/SKILL.md');
    useUiStore.getState().clearArchiveTargets(['/s/b/SKILL.md']);
    expect(useUiStore.getState().archiveTargets).toEqual({ '/s/c/SKILL.md': '/s/a/SKILL.md' });
  });

  it('hydratePrefs 写入忽略对与阈值', async () => {
    const { useUiStore } = await import('../src/store');
    useUiStore.getState().hydratePrefs({ ignoredPairs: ['a|b'], showThreshold: 0.7 });
    expect(useUiStore.getState()).toMatchObject({ ignoredPairs: ['a|b'], similarityThreshold: 0.7 });
  });
});
