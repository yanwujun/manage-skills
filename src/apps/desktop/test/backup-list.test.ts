import { describe, expect, it, vi } from 'vitest';

const backend = vi.hoisted(() => {
  const root = 'C:\\Users\\dev\\.manage-skills\\backups';
  const entries = [
    { name: '20260101-000000', isFile: false, isDirectory: true },
    { name: 'promote-20260102', isFile: false, isDirectory: true },
    { name: 'prune-20260103', isFile: false, isDirectory: true },
    { name: 'misc', isFile: false, isDirectory: true },
    { name: '20260102T00-00-00-000Z', isFile: false, isDirectory: true },
  ];
  const normalize = (path: string): string => path.replace(/\//g, '\\').replace(/\\+$/, '');
  const handlers: Record<string, (args: Record<string, unknown>) => unknown> = {
    app_paths: () => ({
      home: 'C:\\Users\\dev',
      manageSkillsDir: 'C:\\Users\\dev\\.manage-skills',
      index: 'C:\\Users\\dev\\.manage-skills\\index.json',
      similarity: 'C:\\Users\\dev\\.manage-skills\\similarity.json',
      history: 'C:\\Users\\dev\\.manage-skills\\history.jsonl',
      config: 'C:\\Users\\dev\\.manage-skills\\config.json',
      desktopSettings: 'C:\\Users\\dev\\.manage-skills\\desktop-settings.json',
      version: '0.0.1',
    }),
    read_dir: (args) => {
      const path = normalize(String(args.path));
      if (path === root) return entries;
      if (path === `${root}\\20260101-000000`) {
        return [{ name: 'manifest.json', isFile: true, isDirectory: false }];
      }
      if (path === `${root}\\20260102T00-00-00-000Z`) return [];
      throw new Error(`missing dir: ${path}`);
    },
    stat: () => ({
      size: 0,
      mtimeMs: 123,
      isFile: false,
      isDirectory: true,
      isSymlink: false,
    }),
  };
  return { handlers };
});

vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (cmd: string, args: Record<string, unknown> = {}) => {
    const handler = backend.handlers[cmd];
    if (!handler) throw new Error(`unhandled command: ${cmd}`);
    return handler(args);
  },
}));

import { listBackups } from '../src/api/backup';

describe('桌面端备份列表过滤', () => {
  it('只列出同步时间戳备份目录', async () => {
    const infos = await listBackups();
    expect(infos.map((item) => item.name)).toEqual([
      '20260102T00-00-00-000Z',
      '20260101-000000',
    ]);
    expect(infos.find((item) => item.name === '20260101-000000')).toMatchObject({
      fileCount: 1,
      mtimeMs: 123,
    });
  });
});
