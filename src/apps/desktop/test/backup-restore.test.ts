import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, readFile, readdir, rm, stat as fsStat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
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

import {
  readBackupManifest,
  restoreDesktopBackup,
  summarizeRestoreScope,
} from '../src/api/backup';
import { createNodeTauriHandlers } from './helpers/node-tauri-backend';

const tempRoots: string[] = [];

afterEach(async () => {
  while (tempRoots.length > 0) {
    const root = tempRoots.pop();
    if (root) await rm(root, { recursive: true, force: true });
  }
});

async function makeHome(): Promise<string> {
  const home = await mkdtemp(join(tmpdir(), 'msk-desktop-restore-'));
  tempRoots.push(home);
  return home;
}

interface SeedEntry {
  skillName: string;
  originalPath: string;
  backupContent: string;
  currentContent?: string;
  action?: 'update' | 'archive';
  backupFileName?: string;
  backupPathOverride?: string;
  hashOverride?: string;
}

interface SeedOptions {
  name?: string;
  manifestRaw?: string;
  allowedRoots?: string[];
  skipBackupFiles?: boolean;
}

async function createBackup(home: string, entries: SeedEntry[], options: SeedOptions = {}) {
  const name = options.name ?? '20260101-000000';
  const backupDir = join(home, '.manage-skills', 'backups', name);
  await mkdir(backupDir, { recursive: true });
  const manifestEntries = [];
  for (const [index, entry] of entries.entries()) {
    if (entry.currentContent !== undefined) {
      await mkdir(dirname(entry.originalPath), { recursive: true });
      await writeFile(entry.originalPath, entry.currentContent, 'utf8');
    }
    const backupFile = join(backupDir, entry.backupFileName ?? `${index}-${entry.skillName}-SKILL.md`);
    if (!entry.backupPathOverride && !options.skipBackupFiles) {
      await writeFile(backupFile, entry.backupContent, 'utf8');
    }
    manifestEntries.push({
      ...(entry.action ? { action: entry.action } : {}),
      skillName: entry.skillName,
      originalPath: entry.originalPath,
      backupPath: entry.backupPathOverride ?? backupFile,
      hash: entry.hashOverride ?? sha256Hex(utf8Encode(entry.backupContent)),
    });
  }
  if (options.manifestRaw !== undefined) {
    await writeFile(join(backupDir, 'manifest.json'), options.manifestRaw, 'utf8');
  } else {
    await writeFile(
      join(backupDir, 'manifest.json'),
      JSON.stringify(
        {
          planId: 'desktop-test',
          createdAt: '2026-01-01T00:00:00.000Z',
          entries: manifestEntries,
        },
        null,
        2,
      ),
      'utf8',
    );
  }
  backend.handlers = createNodeTauriHandlers({
    home,
    allowedRoots: options.allowedRoots ?? [],
  });
  return { home, name, backupDir };
}

async function exists(path: string): Promise<boolean> {
  try {
    await fsStat(path);
    return true;
  } catch {
    return false;
  }
}

describe('桌面端备份清单与恢复范围', () => {
  it('解析合法清单并兼容缺省 action，汇总去重技能与条目数', async () => {
    const home = await makeHome();
    const first = join(home, '.claude', 'skills', 'demo', 'SKILL.md');
    const second = join(home, '.cursor', 'skills', 'demo', 'SKILL.md');
    const third = join(home, '.claude', 'skills', 'other', 'SKILL.md');
    const { name } = await createBackup(home, [
      { skillName: 'demo', originalPath: first, backupContent: 'A' },
      { skillName: 'demo', originalPath: second, backupContent: 'B', action: 'update' },
      { skillName: 'other', originalPath: third, backupContent: 'C', action: 'archive' },
    ]);

    const manifest = await readBackupManifest(name);
    expect(manifest.planId).toBe('desktop-test');
    expect(manifest.entries).toHaveLength(3);
    expect(manifest.entries[0]).not.toHaveProperty('action');
    expect(manifest.entries[1]?.action).toBe('update');
    expect(manifest.entries[2]?.action).toBe('archive');

    expect(summarizeRestoreScope(manifest)).toEqual({
      skills: ['demo', 'other'],
      entryCount: 3,
      isFull: true,
    });
    expect(summarizeRestoreScope(manifest, 'demo')).toEqual({
      skills: ['demo', 'other'],
      entryCount: 2,
      isFull: false,
    });
  });

  it('拒绝非法备份名、损坏清单与越界 backupPath', async () => {
    const home = await makeHome();
    const skillPath = join(home, '.claude', 'skills', 'demo', 'SKILL.md');
    const { name, backupDir } = await createBackup(home, [
      { skillName: 'demo', originalPath: skillPath, backupContent: '备份内容' },
    ]);

    for (const badName of ['promote-20260101', 'prune-20260101', '../20260101-000000', '20260101-000000/x', '20260101-000000\\x', '..']) {
      await expect(readBackupManifest(badName)).rejects.toThrow('非法备份名');
      await expect(restoreDesktopBackup(badName)).rejects.toThrow('非法备份名');
    }

    const outsideFile = join(home, 'outside.md');
    await writeFile(outsideFile, '外部文件', 'utf8');
    const escaped = await createBackup(
      home,
      [
        {
          skillName: 'demo',
          originalPath: skillPath,
          backupContent: 'x',
          backupPathOverride: outsideFile,
          hashOverride: sha256Hex(utf8Encode('外部文件')),
        },
      ],
      { name: '20260102-000000' },
    );
    await expect(readBackupManifest(escaped.name)).rejects.toThrow('backupPath 不在当前备份目录内');

    const malformedDir = join(home, '.manage-skills', 'backups', '20260103-000000');
    await mkdir(malformedDir, { recursive: true });
    await writeFile(join(malformedDir, 'manifest.json'), '{', 'utf8');
    await expect(readBackupManifest('20260103-000000')).rejects.toThrow('不是有效 JSON');

    await writeFile(join(malformedDir, 'manifest.json'), JSON.stringify({ entries: 'bad' }), 'utf8');
    await expect(readBackupManifest('20260103-000000')).rejects.toThrow('entries 必须是数组');

    // 文件名合法但 backupDir 已存在的清单仍可读取
    expect((await readBackupManifest(name)).entries).toHaveLength(1);
    expect(backupDir).toContain(name);
  });
});

describe('桌面端从同步备份恢复', () => {
  it('全量恢复写回备份内容，先创建 pre-restore 备份并释放锁', async () => {
    const home = await makeHome();
    const claudePath = join(home, '.claude', 'skills', 'demo', 'SKILL.md');
    const cursorPath = join(home, '.cursor', 'skills', 'other', 'SKILL.md');
    const { name, backupDir } = await createBackup(home, [
      { skillName: 'demo', originalPath: claudePath, backupContent: '备份-演示', currentContent: '当前-演示' },
      { skillName: 'other', originalPath: cursorPath, backupContent: '备份-其他', currentContent: '当前-其他' },
    ]);

    const report = await restoreDesktopBackup(name);
    expect(report).toMatchObject({ restored: 2, failed: 0 });
    expect(report.results.map((item) => item.path).sort()).toEqual([claudePath, cursorPath].sort());
    expect(await readFile(claudePath, 'utf8')).toBe('备份-演示');
    expect(await readFile(cursorPath, 'utf8')).toBe('备份-其他');

    const preRestoreRoot = join(backupDir, 'pre-restore');
    const stamps = await readdir(preRestoreRoot);
    expect(stamps).toHaveLength(1);
    const preDir = join(preRestoreRoot, stamps[0]!);
    const preFiles = await readdir(preDir);
    expect(preFiles).toHaveLength(2);
    const preContents = await Promise.all(preFiles.map((file) => readFile(join(preDir, file), 'utf8')));
    expect(preContents.sort()).toEqual(['当前-演示', '当前-其他'].sort());

    expect(await exists(join(home, '.manage-skills', 'backups', '.lock'))).toBe(false);
  });

  it('单技能恢复只写该技能条目，其它技能保持不变', async () => {
    const home = await makeHome();
    const demoPath = join(home, '.claude', 'skills', 'demo', 'SKILL.md');
    const otherPath = join(home, '.claude', 'skills', 'other', 'SKILL.md');
    const { name } = await createBackup(home, [
      { skillName: 'demo', originalPath: demoPath, backupContent: '备份-demo', currentContent: '当前-demo' },
      { skillName: 'other', originalPath: otherPath, backupContent: '备份-other', currentContent: '当前-other' },
    ]);

    const report = await restoreDesktopBackup(name, { skillName: 'demo' });
    expect(report).toMatchObject({ restored: 1, failed: 0 });
    expect(report.results).toHaveLength(1);
    expect(report.results[0]).toMatchObject({ path: demoPath, status: 'restored' });
    expect(await readFile(demoPath, 'utf8')).toBe('备份-demo');
    expect(await readFile(otherPath, 'utf8')).toBe('当前-other');
  });

  it('备份内容 hash 与清单不一致时失败且不写目标', async () => {
    const home = await makeHome();
    const skillPath = join(home, '.claude', 'skills', 'demo', 'SKILL.md');
    const { name, backupDir } = await createBackup(home, [
      { skillName: 'demo', originalPath: skillPath, backupContent: '备份内容', currentContent: '当前内容' },
    ]);
    // 篡改备份文件内容，使 sha256 与清单不一致
    await writeFile(join(backupDir, '0-demo-SKILL.md'), '被篡改的备份', 'utf8');

    const report = await restoreDesktopBackup(name);
    expect(report).toMatchObject({ restored: 0, failed: 1 });
    expect(report.results[0]?.reason).toContain('hash 与清单不一致');
    expect(await readFile(skillPath, 'utf8')).toBe('当前内容');
    expect(await exists(join(backupDir, 'pre-restore'))).toBe(false);
    expect(await exists(join(home, '.manage-skills', 'backups', '.lock'))).toBe(false);
  });

  it('已有同步锁时拒绝恢复且不覆盖锁与目标', async () => {
    const home = await makeHome();
    const skillPath = join(home, '.claude', 'skills', 'demo', 'SKILL.md');
    const { name } = await createBackup(home, [
      { skillName: 'demo', originalPath: skillPath, backupContent: '备份内容', currentContent: '当前内容' },
    ]);
    const lockPath = join(home, '.manage-skills', 'backups', '.lock');
    await writeFile(lockPath, 'busy-lock', 'utf8');

    await expect(restoreDesktopBackup(name)).rejects.toThrow('已有同步任务在执行');
    expect(await readFile(lockPath, 'utf8')).toBe('busy-lock');
    expect(await readFile(skillPath, 'utf8')).toBe('当前内容');
  });

  it('目标父目录缺失且不在 ~/.manage-skills 内时明确报错', async () => {
    const home = await makeHome();
    await mkdir(join(home, '.claude', 'skills'), { recursive: true });
    const missingPath = join(home, '.claude', 'skills', 'missing', 'demo', 'SKILL.md');
    const { name } = await createBackup(home, [
      { skillName: 'demo', originalPath: missingPath, backupContent: '备份内容' },
    ]);

    const report = await restoreDesktopBackup(name);
    expect(report).toMatchObject({ restored: 0, failed: 1 });
    expect(report.results[0]?.reason).toBe('恢复目标父目录不存在或不在可创建范围');
    expect(await exists(missingPath)).toBe(false);
    expect(await exists(join(home, '.manage-skills', 'backups', '.lock'))).toBe(false);
  });

  it('allowedRoots 不来自 manifest：外部 originalPath 被拒绝', async () => {
    const home = await makeHome();
    const outsidePath = join(home, 'outside-root', 'demo', 'SKILL.md');
    const { name, backupDir } = await createBackup(home, [
      { skillName: 'demo', originalPath: outsidePath, backupContent: '备份内容', currentContent: '当前内容' },
    ]);

    const report = await restoreDesktopBackup(name);
    expect(report).toMatchObject({ restored: 0, failed: 1 });
    expect(report.results[0]?.reason).toContain('恢复目标路径不在允许根目录内');
    expect(await readFile(outsidePath, 'utf8')).toBe('当前内容');
    expect(await exists(join(backupDir, 'pre-restore'))).toBe(false);
  });

  it('允许恢复根来自配置扫描根与桌面已授权根', async () => {
    const home = await makeHome();
    const configuredRoot = join(home, 'custom-skills');
    const allowedRoot = join(home, 'granted-skills');
    const configuredPath = join(configuredRoot, 'demo', 'SKILL.md');
    const allowedPath = join(allowedRoot, 'other', 'SKILL.md');
    const manageDir = join(home, '.manage-skills');
    await mkdir(manageDir, { recursive: true });
    await writeFile(
      join(manageDir, 'config.json'),
      JSON.stringify({ scanRoots: [{ path: configuredRoot }] }),
      'utf8',
    );
    const { name } = await createBackup(
      home,
      [
        { skillName: 'demo', originalPath: configuredPath, backupContent: '配置根备份', currentContent: '配置根当前' },
        { skillName: 'other', originalPath: allowedPath, backupContent: '授权根备份', currentContent: '授权根当前' },
      ],
      { allowedRoots: [allowedRoot] },
    );

    const report = await restoreDesktopBackup(name);
    expect(report).toMatchObject({ restored: 2, failed: 0 });
    expect(await readFile(configuredPath, 'utf8')).toBe('配置根备份');
    expect(await readFile(allowedPath, 'utf8')).toBe('授权根备份');
  });
});
