import { describe, expect, it } from 'vitest';
import { isSyncBackupName, pruneBackups } from '../src/index.js';
import { createMemoryFs } from './helpers/memory-fs.js';

const ROOT = '/home/dev/.manage-skills/backups';

function backups(names: string[]) {
  return createMemoryFs(
    Object.fromEntries(names.map((name) => [`${ROOT}/${name}/SKILL.md`, `backup ${name}`])),
  );
}

describe('pruneBackups', () => {
  it('保留最近 keep 份，删除更旧的目录', async () => {
    const memory = backups(['20260101-000000', '20260102-000000', '20260103-000000']);
    const result = await pruneBackups(memory.fs, ROOT, 2);

    expect(result.total).toBe(3);
    expect(result.kept).toEqual(['20260103-000000', '20260102-000000']);
    expect(result.removed).toEqual(['20260101-000000']);
    expect(await memory.fs.stat(`${ROOT}/20260101-000000`)).toBeNull();
    expect(await memory.fs.stat(`${ROOT}/20260103-000000/SKILL.md`)).not.toBeNull();
  });

  it('dry-run 只计算不删除', async () => {
    const memory = backups(['20260101-000000', '20260102-000000']);
    const result = await pruneBackups(memory.fs, ROOT, 1, { dryRun: true });

    expect(result.removed).toEqual(['20260101-000000']);
    expect(await memory.fs.stat(`${ROOT}/20260101-000000/SKILL.md`)).not.toBeNull();
  });

  it('备份目录不存在时返回空结果', async () => {
    const memory = createMemoryFs();
    const result = await pruneBackups(memory.fs, ROOT, 50);
    expect(result).toEqual({ total: 0, kept: [], removed: [], dryRun: false });
  });

  it('keep 非正整数时报错', async () => {
    const memory = createMemoryFs();
    await expect(pruneBackups(memory.fs, ROOT, 0)).rejects.toThrow('keep 必须是正整数');
  });

  it('仅同步时间戳目录参与保留与清理，promote/prune/未知目录不删除也不占名额', async () => {
    const memory = backups([
      '20260101-000000',
      '20260102-000000',
      'promote-20260103',
      'prune-20260104',
      'unknown-dir',
    ]);
    const result = await pruneBackups(memory.fs, ROOT, 1);

    expect(result.total).toBe(2);
    expect(result.kept).toEqual(['20260102-000000']);
    expect(result.removed).toEqual(['20260101-000000']);
    expect(await memory.fs.stat(`${ROOT}/20260101-000000`)).toBeNull();
    for (const kept of ['20260102-000000', 'promote-20260103', 'prune-20260104', 'unknown-dir']) {
      expect(await memory.fs.stat(`${ROOT}/${kept}/SKILL.md`)).not.toBeNull();
    }
  });

  it('识别同步备份目录名', () => {
    expect(isSyncBackupName('20260101-000000')).toBe(true);
    expect(isSyncBackupName('2026-12-24_15-39-55')).toBe(true);
    expect(isSyncBackupName('2026-12-24_15-39-55-2')).toBe(true);
    expect(isSyncBackupName('2026-12-24_15-39-55-10')).toBe(true);
    expect(isSyncBackupName('2026-12-24T08-33-52-648Z')).toBe(true);
    expect(isSyncBackupName('promote-20260101')).toBe(false);
    expect(isSyncBackupName('prune-20260101')).toBe(false);
    expect(isSyncBackupName('.lock')).toBe(false);
    expect(isSyncBackupName('misc')).toBe(false);
  });
});