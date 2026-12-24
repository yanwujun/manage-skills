import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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

import { scanAndSaveIndex } from '../src/api/adapter';
import { createNodeTauriHandlers } from './helpers/node-tauri-backend';

const tempRoots: string[] = [];

afterEach(async () => {
  while (tempRoots.length > 0) {
    const root = tempRoots.pop();
    if (root) await rm(root, { recursive: true, force: true });
  }
});

describe('桌面端 WSL home 扫描', () => {
  it('把可达发行版的 WSL 技能纳入索引并跳过不可达发行版', async () => {
    const home = await mkdtemp(join(tmpdir(), 'msk-wsl-home-'));
    const wslHome = await mkdtemp(join(tmpdir(), 'msk-wsl-ubuntu-'));
    tempRoots.push(home, wslHome);
    const skillDir = join(wslHome, '.claude', 'skills', 'wsl-skill');
    await mkdir(skillDir, { recursive: true });
    await writeFile(
      join(skillDir, 'SKILL.md'),
      '---\nname: wsl-skill\ndescription: 来自 WSL\nversion: 1.0.0\n---\n\n正文\n',
      'utf8',
    );

    const wslPrefix = '\\\\wsl$\\Ubuntu\\home\\dev';
    backend.handlers = createNodeTauriHandlers({
      home,
      wslDistros: [
        { name: 'Ubuntu', reachable: true, homes: [wslPrefix] },
        { name: 'Debian', reachable: false, homes: ['\\\\wsl$\\Debian\\home\\dev'] },
      ],
      wslPathMap: { [wslPrefix]: wslHome },
    });

    const result = await scanAndSaveIndex();
    const wslSkill = result.skills.find((skill) => skill.frontmatter.name === 'wsl-skill');
    expect(wslSkill?.path).toBe(`${wslPrefix}\\.claude\\skills\\wsl-skill\\SKILL.md`);
    expect(wslSkill?.instanceId).toContain('wsl$');
    expect(result.skills.some((skill) => skill.path.toLowerCase().includes('debian'))).toBe(false);
  });
});
