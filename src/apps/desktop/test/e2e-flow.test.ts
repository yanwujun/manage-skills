import { describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { sha256Hex, utf8Encode, type SkillRecord } from '@manage-skills/core';
import { buildConflicts } from '../src/features/conflicts/conflicts';
import { buildSyncQueue } from '../src/features/sync/queue';
import { executeSyncQueue } from '../src/features/sync/execute';
import { createNodeDeps } from './helpers/node-sync-deps';

describe('desktop end-to-end flow (isolated temp HOME)', () => {
  it('completes scan -> conflict select -> preview -> execute -> restore across 4 instances', async () => {
    const fakeHome = await mkdtemp(join(tmpdir(), 'msk-desktop-e2e-'));
    try {
      const manageSkillsDir = join(fakeHome, '.manage-skills');
      const agents = [
        { id: 'claude-code' as const, instanceId: 'claude-code:global', dir: join(fakeHome, '.claude-global', 'skills', 'demo') },
        { id: 'claude-code' as const, instanceId: 'claude-code:wsl', dir: join(fakeHome, '.claude-wsl', 'skills', 'demo') },
        { id: 'claude-code' as const, instanceId: 'claude-code:project', dir: join(fakeHome, '.claude-project', 'skills', 'demo') },
        { id: 'claude-code' as const, instanceId: 'claude-code:extra', dir: join(fakeHome, '.claude-extra', 'skills', 'demo') },
      ];

      const contents: string[] = [];
      for (const [idx, agent] of agents.entries()) {
        await mkdir(agent.dir, { recursive: true });
        const text = `---\nname: demo\ndescription: version ${idx}\n---\nbody ${idx}\n`;
        contents.push(text);
        await writeFile(join(agent.dir, 'SKILL.md'), text, 'utf8');
      }

      const skills: SkillRecord[] = agents.map((agent, idx) => ({
        id: `${agent.id}:demo/SKILL.md`,
        instanceId: agent.instanceId,
        agent: agent.id,
        root: dirname(agent.dir),
        path: join(agent.dir, 'SKILL.md'),
        relativePath: 'demo/SKILL.md',
        hash: sha256Hex(utf8Encode(contents[idx]!)),
        size: 50,
        mtimeMs: 1000 + idx,
        frontmatter: { name: 'demo', description: `version ${idx}` },
        status: 'ok',
      }));

      // 1. 冲突分组：4 个实例存在同名不同 hash
      const conflicts = buildConflicts(skills);
      expect(conflicts).toHaveLength(1);
      expect(conflicts[0]!.sides).toHaveLength(4);

      // 2. 选边（保留 claude-code）并生成同步队列，此时不写盘
      const chosenPath = skills[0]!.path;
      const queue = buildSyncQueue(skills, { demo: chosenPath });
      expect(queue).toHaveLength(3);
      expect(await readFile(skills[1]!.path, 'utf8')).toContain('version 1');

      // 3. 执行同步（备份 -> 原子写）
      const progressCalls: Array<[number, number]> = [];
      const outcome = await executeSyncQueue(
        queue,
        (done, total) => progressCalls.push([done, total]),
        createNodeDeps(manageSkillsDir),
      );
      expect(outcome.summary).toEqual({ created: 0, updated: 3, archived: 0, skipped: 0, failed: 0 });
      expect(progressCalls[progressCalls.length - 1]).toEqual([3, 3]);

      // 4. 验证目标内容已同步为 version 0
      for (const target of skills.slice(1)) {
        expect(await readFile(target.path, 'utf8')).toContain('version 0');
      }

      // 5. 验证 manifest 完整并模拟恢复
      const manifestRaw = await readFile(join(outcome.backupDir, 'manifest.json'), 'utf8');
      const manifest = JSON.parse(manifestRaw) as {
        entries: Array<{ originalPath: string; backupPath: string }>;
      };
      expect(manifest.entries).toHaveLength(3);
      for (const entry of manifest.entries) {
        const backupContent = await readFile(entry.backupPath, 'utf8');
        await writeFile(entry.originalPath, backupContent, 'utf8');
      }
      expect(await readFile(skills[1]!.path, 'utf8')).toContain('version 1');
    } finally {
      await rm(fakeHome, { recursive: true, force: true });
    }
  });
});
