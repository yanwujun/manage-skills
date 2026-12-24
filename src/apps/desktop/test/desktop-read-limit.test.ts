import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const backend = vi.hoisted(() => ({
  handlers: {} as Record<string, (args: Record<string, unknown>) => unknown>,
  calls: [] as Array<{ cmd: string; path?: string }>,
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (cmd: string, args: Record<string, unknown> = {}) => {
    backend.calls.push({
      cmd,
      ...(typeof args.path === 'string' ? { path: args.path } : {}),
    });
    const handler = backend.handlers[cmd];
    if (!handler) throw new Error(`unhandled command: ${cmd}`);
    return handler(args);
  },
}));

import { MAX_DESKTOP_FILE_BYTES, readFileBytes, readTextFile } from '../src/api/fs';
import { scanAndSaveIndex } from '../src/api/adapter';
import { createNodeTauriHandlers } from './helpers/node-tauri-backend';

const tempRoots: string[] = [];

afterEach(async () => {
  backend.calls = [];
  while (tempRoots.length > 0) {
    const root = tempRoots.pop();
    if (root) await rm(root, { recursive: true, force: true });
  }
});

describe('桌面端读取大小上限', () => {
  it('读取接口在调用后端读取前按 stat.size 拒绝超大文件', async () => {
    const home = await mkdtemp(join(tmpdir(), 'msk-read-limit-'));
    tempRoots.push(home);
    const big = join(home, '.claude', 'skills', 'big', 'SKILL.md');
    await mkdir(join(home, '.claude', 'skills', 'big'), { recursive: true });
    await writeFile(big, Buffer.alloc(MAX_DESKTOP_FILE_BYTES + 1, 97));
    backend.handlers = createNodeTauriHandlers({ home });

    await expect(readTextFile(big)).rejects.toThrow('超过 2 MB');
    await expect(readFileBytes(big)).rejects.toThrow('超过 2 MB');
    expect(backend.calls.some((call) => call.cmd === 'read_text_file')).toBe(false);
    expect(backend.calls.some((call) => call.cmd === 'read_file_bytes')).toBe(false);
  });

  it('扫描遇到超大 SKILL.md 时按 read-failed 跳过，其余技能正常完成', async () => {
    const home = await mkdtemp(join(tmpdir(), 'msk-scan-limit-'));
    tempRoots.push(home);
    const bigDir = join(home, '.claude', 'skills', 'big');
    const smallDir = join(home, '.claude', 'skills', 'small');
    await mkdir(bigDir, { recursive: true });
    await mkdir(smallDir, { recursive: true });
    const big = join(bigDir, 'SKILL.md');
    const small = join(smallDir, 'SKILL.md');
    await writeFile(big, Buffer.alloc(MAX_DESKTOP_FILE_BYTES + 1, 97));
    await writeFile(
      small,
      '---\nname: small\ndescription: 正常技能\nversion: 1.0.0\n---\n\n正文\n',
      'utf8',
    );
    backend.handlers = createNodeTauriHandlers({ home });

    const result = await scanAndSaveIndex();
    const bigSkill = result.skills.find((skill) => skill.path === big);
    const smallSkill = result.skills.find((skill) => skill.path === small);
    expect(bigSkill?.status).toBe('invalid');
    expect(bigSkill?.errorKind).toBe('read-failed');
    expect(bigSkill?.error).toContain('超过 2 MB');
    expect(smallSkill?.status).toBe('ok');
    expect(smallSkill?.frontmatter.name).toBe('small');
    expect(
      backend.calls.some((call) => call.cmd === 'read_file_bytes' && call.path === big),
    ).toBe(false);
  });
});
