import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sha256Hex, utf8Encode } from '@manage-skills/core';

const backend = vi.hoisted(() => ({
  handlers: {} as Record<string, (args: Record<string, unknown>) => unknown>,
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (cmd: string, args: Record<string, unknown> = {}) => {
    const handler = backend.handlers[cmd];
    if (!handler) throw new Error(`unhandled command: ${cmd}`);
    return handler(args);
  },
}));

import { createDesktopFs, recordDesktopSyncHistory, scanAndSaveIndex } from '../src/api/adapter';
import { createNodeTauriHandlers } from './helpers/node-tauri-backend';

const tempRoots: string[] = [];

afterEach(async () => {
  while (tempRoots.length > 0) {
    const root = tempRoots.pop();
    if (root) await rm(root, { recursive: true, force: true });
  }
});

async function makeHome(): Promise<string> {
  const home = await mkdtemp(join(tmpdir(), 'msk-desktop-history-'));
  tempRoots.push(home);
  return home;
}

async function writeSkill(home: string, agentDir: string, name: string, content: string): Promise<string> {
  const dir = join(home, agentDir, 'skills', name);
  await mkdir(dir, { recursive: true });
  const path = join(dir, 'SKILL.md');
  await writeFile(path, content, 'utf8');
  return path;
}

async function readHistory(home: string): Promise<Array<Record<string, unknown>>> {
  const text = await readFile(join(home, '.manage-skills', 'history.jsonl'), 'utf8');
  return text
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

describe('桌面端扫描与同步写入版本历史', () => {
  it('首次扫描写入 cause: scan 历史与内容快照，重复扫描不重复', async () => {
    const home = await makeHome();
    const text = '---\nname: demo\nversion: 1.0.0\n---\n正文\n';
    const skillPath = await writeSkill(home, '.claude', 'demo', text);
    backend.handlers = createNodeTauriHandlers({ home });

    const first = await scanAndSaveIndex();
    expect(first.skills).toHaveLength(1);
    expect(first.historyAdded).toBe(1);
    expect(first.historyWarnings).toBeUndefined();

    const hash = sha256Hex(utf8Encode(text));
    const entries = await readHistory(home);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      path: skillPath,
      name: 'demo',
      hash,
      version: '1.0.0',
      cause: 'scan',
    });
    const blob = await readFile(join(home, '.manage-skills', 'blobs', `${hash}.md`), 'utf8');
    expect(blob).toBe(text);

    // lstat 复用桌面 stat 元数据并标记符号链接字段
    const fs = createDesktopFs();
    expect(await fs.lstat(skillPath)).toMatchObject({
      isFile: true,
      isDirectory: false,
      isSymbolicLink: false,
    });
    expect(await fs.lstat(join(home, 'missing', 'SKILL.md'))).toBeNull();

    const second = await scanAndSaveIndex();
    expect(second.historyAdded).toBe(0);
    expect(await readHistory(home)).toHaveLength(1);
  });

  it('内容变化后扫描新增一条历史', async () => {
    const home = await makeHome();
    const firstText = '---\nname: demo\nversion: 1.0.0\n---\n第一版\n';
    const skillPath = await writeSkill(home, '.claude', 'demo', firstText);
    backend.handlers = createNodeTauriHandlers({ home });
    await scanAndSaveIndex();

    const nextText = '---\nname: demo\nversion: 1.1.0\n---\n第二版\n';
    await writeFile(skillPath, nextText, 'utf8');
    const result = await scanAndSaveIndex();
    expect(result.historyAdded).toBe(1);

    const entries = await readHistory(home);
    expect(entries).toHaveLength(2);
    expect(entries.every((entry) => entry.cause === 'scan')).toBe(true);
    expect(entries[1]).toMatchObject({
      path: skillPath,
      hash: sha256Hex(utf8Encode(nextText)),
      version: '1.1.0',
      cause: 'scan',
    });
  });

  it('同步 created/updated 写 cause: sync，archived/skipped/failed 忽略，后续扫描不重复', async () => {
    const home = await makeHome();
    const updatedText = '---\nname: demo\n---\n已同步更新\n';
    const createdText = '---\nname: fresh\n---\n新建技能\n';
    const updatedPath = await writeSkill(home, '.claude', 'demo', updatedText);
    const createdPath = await writeSkill(home, '.cursor', 'fresh', createdText);
    backend.handlers = createNodeTauriHandlers({ home });

    const queue = [
      { id: 'u1', targetPath: updatedPath, targetAgent: 'claude-code' as const, targetInstance: 'claude-code:global' },
      { id: 'c1', targetPath: createdPath, targetAgent: 'cursor' as const, targetInstance: 'cursor:global' },
      { id: 'a1', targetPath: join(home, '.claude', 'skills', 'archived', 'SKILL.md'), targetAgent: 'claude-code' as const },
      { id: 's1', targetPath: join(home, '.claude', 'skills', 'skipped', 'SKILL.md'), targetAgent: 'claude-code' as const },
      { id: 'f1', targetPath: join(home, '.claude', 'skills', 'failed', 'SKILL.md'), targetAgent: 'claude-code' as const },
    ];
    const results = [
      { id: 'u1', skillName: 'demo', status: 'updated' },
      { id: 'c1', skillName: 'fresh', status: 'created' },
      { id: 'a1', skillName: 'archived', status: 'archived' },
      { id: 's1', skillName: 'skipped', status: 'skipped' },
      { id: 'f1', skillName: 'failed', status: 'failed' },
    ];

    const history = await recordDesktopSyncHistory(queue, results);
    expect(history.added).toBe(2);
    expect(history.warnings).toEqual([]);

    const entries = await readHistory(home);
    expect(entries).toHaveLength(2);
    expect(entries.map((entry) => entry.path).sort()).toEqual([updatedPath, createdPath].sort());
    expect(entries.every((entry) => entry.cause === 'sync')).toBe(true);
    const updatedEntry = entries.find((entry) => entry.path === updatedPath);
    expect(updatedEntry).toMatchObject({
      agent: 'claude-code',
      instanceId: 'claude-code:global',
      hash: sha256Hex(utf8Encode(updatedText)),
      cause: 'sync',
    });
    const createdEntry = entries.find((entry) => entry.path === createdPath);
    expect(createdEntry).toMatchObject({
      agent: 'cursor',
      instanceId: 'cursor:global',
      hash: sha256Hex(utf8Encode(createdText)),
      cause: 'sync',
    });

    // 随后的索引刷新/扫描不应把同一内容再记成 scan
    const scan = await scanAndSaveIndex();
    expect(scan.historyAdded).toBe(0);
    const afterScan = await readHistory(home);
    expect(afterScan).toHaveLength(2);
    expect(afterScan.every((entry) => entry.cause === 'sync')).toBe(true);
  });

  it('历史写入失败只返回警告，不阻断索引与同步结果', async () => {
    const home = await makeHome();
    await writeSkill(home, '.claude', 'demo', '---\nname: demo\n---\n正文\n');
    backend.handlers = createNodeTauriHandlers({
      home,
      failWrite: (path) => path.endsWith('history.jsonl'),
    });

    const scan = await scanAndSaveIndex();
    expect(scan.skills).toHaveLength(1);
    expect(scan.scanned).toBeGreaterThanOrEqual(1);
    expect(scan.historyAdded).toBe(0);
    expect(scan.historyWarnings?.join('；')).toContain('扫描历史写入失败');

    const sync = await recordDesktopSyncHistory(
      [{ id: 'u1', targetPath: join(home, '.claude', 'skills', 'demo', 'SKILL.md'), targetAgent: 'claude-code' }],
      [{ id: 'u1', skillName: 'demo', status: 'updated' }],
    );
    expect(sync.added).toBe(0);
    expect(sync.warnings.join('；')).toContain('同步历史写入失败');
  });
});
