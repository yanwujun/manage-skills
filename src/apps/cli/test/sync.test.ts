import { promises as fsp } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  loadPlan,
  saveIndex,
  savePlan,
  sha256Hex,
  utf8Encode,
  type BackupManifest,
  type ManageSkillsIndex,
  type SkillRecord,
  type SyncPlan,
} from '@manage-skills/core';
import { runSyncApply, runSyncPlan, runSyncRestore } from '../src/commands/sync.js';
import { createNodeFs } from '../src/io/node-fs.js';
import { backupsDir, indexPath, manageSkillsDir, planPath } from '../src/io/paths.js';

const fs = createNodeFs();

const content = (name: string, body: string): string =>
  `---\nname: ${name}\ndescription: ${name}\n---\n\n${body}\n`;

let workDir = '';
let previousHome = '';
let previousUserProfile = '';

function useHome(home: string): void {
  process.env['HOME'] = home;
  process.env['USERPROFILE'] = home;
}

function recordOf(root: string, name: string, text: string): SkillRecord {
  const path = join(root, name, 'SKILL.md');
  const bytes = utf8Encode(text);
  return {
    id: `claude:global:${path}`,
    instanceId: 'claude:global',
    agent: 'claude-code',
    root,
    path,
    relativePath: `${name}/SKILL.md`,
    hash: sha256Hex(bytes),
    size: bytes.length,
    mtimeMs: 1000,
    frontmatter: { name },
    status: 'ok',
  };
}

async function writeSpoke(root: string, name: string, body: string): Promise<SkillRecord> {
  const dir = join(root, name);
  await fsp.mkdir(dir, { recursive: true });
  const text = content(name, body);
  await fsp.writeFile(join(dir, 'SKILL.md'), text, 'utf8');
  return recordOf(root, name, text);
}

async function writeIndex(home: string, skills: SkillRecord[]): Promise<void> {
  const index: ManageSkillsIndex = {
    schemaVersion: 2,
    generatedAt: '2026-12-24T00:00:00.000Z',
    skills,
  };
  await saveIndex(fs, indexPath(home), index);
}

beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), 'manage-skills-cli-sync-'));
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

describe('CLI sync', () => {
  it('用户自有 hub 的 pull 计划非空并可执行', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const home = join(workDir, 'home-user-hub');
    useHome(home);
    const hub = join(workDir, 'hub-user');
    await fsp.mkdir(join(hub, 'kept'), { recursive: true });
    const spokeRoot = join(home, '.claude', 'skills');
    const record = await writeSpoke(spokeRoot, 'gamma', 'gamma 正文');
    await writeIndex(home, [record]);

    expect(await runSyncPlan({ hub, direction: 'pull' })).toBe(0);
    const plans = await fsp.readdir(join(manageSkillsDir(home), 'plans'));
    expect(plans).toHaveLength(1);
    const planId = plans[0]!.replace(/\.json$/, '');
    const loaded = await loadPlan(fs, planPath(home, planId));
    expect(loaded.plan?.items).toHaveLength(1);
    const target = join(hub, 'kept', 'gamma', 'SKILL.md');
    expect(loaded.plan?.items[0]?.targetPath).toBe(target);

    expect(await runSyncApply({ plan: planId })).toBe(0);
    expect(await fsp.readFile(target, 'utf8')).toContain('gamma 正文');

    // 并发保护：存在 .lock 时拒绝执行且不写目标
    const lockPath = join(backupsDir(home), '.lock');
    await fsp.mkdir(backupsDir(home), { recursive: true });
    await fsp.writeFile(lockPath, 'busy', 'utf8');
    const newText = content('gamma', '更新后的正文');
    await fsp.writeFile(join(spokeRoot, 'gamma', 'SKILL.md'), newText, 'utf8');
    await writeIndex(home, [recordOf(spokeRoot, 'gamma', newText)]);
    expect(await runSyncPlan({ hub, direction: 'pull' })).toBe(0);
    const newPlan = (await fsp.readdir(join(manageSkillsDir(home), 'plans')))
      .filter((name) => name !== `${planId}.json`)[0]!
      .replace(/\.json$/, '');
    await expect(runSyncApply({ plan: newPlan })).rejects.toThrow('已有同步任务在执行');
    expect(await fsp.readFile(target, 'utf8')).toContain('gamma 正文');
    await fsp.rm(lockPath, { force: true });
  });

  it('只读 hub 不生成 pull 写入条目', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const home = join(workDir, 'home-readonly');
    useHome(home);
    const hub = join(home, '.manage-skills', 'cache', 'hub');
    await fsp.mkdir(join(hub, 'kept'), { recursive: true });
    const spokeRoot = join(home, '.claude', 'skills');
    const record = await writeSpoke(spokeRoot, 'delta', 'delta 正文');
    await writeIndex(home, [record]);

    expect(await runSyncPlan({ hub, direction: 'pull' })).toBe(0);
    const plans = await fsp.readdir(join(manageSkillsDir(home), 'plans'));
    const planId = plans[0]!.replace(/\.json$/, '');
    const loaded = await loadPlan(fs, planPath(home, planId));
    expect(loaded.plan?.items).toHaveLength(0);

    expect(await runSyncApply({ plan: planId })).toBe(0);
    await expect(fsp.stat(join(hub, 'kept', 'delta', 'SKILL.md'))).rejects.toThrow();
  });

  it('恢复按实例根与合法计划快照 hubRoot 授权，缺快照时拒绝 hub 目标但恢复实例目标', async () => {
    const logs: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...args) => {
      logs.push(args.map(String).join(' '));
    });
    const home = join(workDir, 'home-restore');
    useHome(home);
    const hub = join(workDir, 'hub-restore');
    const hubSkill = join(hub, 'kept', 'alpha', 'SKILL.md');
    const claudeRoot = join(home, '.claude', 'skills');
    const instanceSkill = join(claudeRoot, 'beta', 'SKILL.md');
    await fsp.mkdir(join(hub, 'kept', 'alpha'), { recursive: true });
    await fsp.mkdir(join(claudeRoot, 'beta'), { recursive: true });
    await fsp.writeFile(hubSkill, content('alpha', '新内容'), 'utf8');
    await fsp.writeFile(instanceSkill, content('beta', '新内容'), 'utf8');

    const backupDir = join(home, '.manage-skills', 'backups', 'restore-case');
    await fsp.mkdir(backupDir, { recursive: true });
    const hubBackupText = content('alpha', '旧内容');
    const instanceBackupText = content('beta', '旧内容');
    const hubBackup = join(backupDir, '0-alpha-SKILL.md');
    const instanceBackup = join(backupDir, '1-beta-SKILL.md');
    await fsp.writeFile(hubBackup, hubBackupText, 'utf8');
    await fsp.writeFile(instanceBackup, instanceBackupText, 'utf8');
    const manifest: BackupManifest = {
      planId: 'plan-restore',
      createdAt: '2026-12-24T00:00:00.000Z',
      entries: [
        {
          skillName: 'alpha',
          originalPath: hubSkill,
          backupPath: hubBackup,
          hash: sha256Hex(utf8Encode(hubBackupText)),
        },
        {
          skillName: 'beta',
          originalPath: instanceSkill,
          backupPath: instanceBackup,
          hash: sha256Hex(utf8Encode(instanceBackupText)),
        },
      ],
    };
    await fsp.writeFile(join(backupDir, 'manifest.json'), JSON.stringify(manifest), 'utf8');

    const plan: SyncPlan = {
      id: 'plan-restore',
      createdAt: '2026-12-24T00:00:00.000Z',
      hubRoot: hub,
      direction: 'pull',
      items: [],
      counts: { create: 0, update: 0, link: 0, skipped: 0, conflict: 0, total: 0 },
    };
    await savePlan(fs, planPath(home, plan.id), plan);

    expect(await runSyncRestore({ backup: backupDir })).toBe(0);
    expect(await fsp.readFile(hubSkill, 'utf8')).toContain('旧内容');
    expect(await fsp.readFile(instanceSkill, 'utf8')).toContain('旧内容');

    // 计划快照缺失：hub 目标不在授权根内，实例目标仍可恢复
    await fsp.writeFile(hubSkill, content('alpha', '再改'), 'utf8');
    await fsp.writeFile(instanceSkill, content('beta', '再改'), 'utf8');
    await fsp.rm(planPath(home, plan.id), { force: true });
    expect(await runSyncRestore({ backup: backupDir })).toBe(2);
    expect(logs.some((line) => line.includes('恢复目标路径不在允许根目录内，拒绝写入'))).toBe(true);
    expect(await fsp.readFile(hubSkill, 'utf8')).toContain('再改');
    expect(await fsp.readFile(instanceSkill, 'utf8')).toContain('旧内容');
  });
});
