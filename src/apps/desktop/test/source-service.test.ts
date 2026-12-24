import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sourceIdFor } from '@manage-skills/core';

const backend = vi.hoisted(() => {
  const state = {
    files: new Map<string, string>(),
    dirs: new Set<string>(),
    head: 'head1',
    diff: {} as Record<string, string[]>,
    calls: [] as string[],
  };
  const norm = (path: string): string => path.replace(/\//g, '\\').replace(/\\+$/, '');
  const parent = (path: string): string => {
    const index = path.lastIndexOf('\\');
    return index > 0 ? path.slice(0, index) : path;
  };
  const addDir = (path: string): void => {
    let current = path;
    while (current && !state.dirs.has(current)) {
      state.dirs.add(current);
      const up = parent(current);
      if (up === current) break;
      current = up;
    }
  };
  const children = (path: string) => {
    const base = norm(path);
    const names = new Map<string, boolean>();
    for (const key of state.files.keys()) {
      if (parent(key) === base) names.set(key.slice(base.length + 1), true);
    }
    for (const dir of state.dirs) {
      if (parent(dir) === base) names.set(dir.slice(base.length + 1), false);
    }
    return [...names].map(([name, isFile]) => ({ name, isFile, isDirectory: !isFile }));
  };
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
    read_text_file: (args) => state.files.get(norm(String(args.path))) ?? Promise.reject(new Error('missing')),
    read_file_bytes: (args) => {
      const content = state.files.get(norm(String(args.path)));
      if (content === undefined) return Promise.reject(new Error('missing'));
      return Array.from(new TextEncoder().encode(content));
    },
    write_text_file_atomic: (args) => {
      const path = norm(String(args.path));
      addDir(parent(path));
      state.files.set(path, String(args.content));
    },
    read_dir: (args) => children(String(args.path)),
    stat: (args) => {
      const path = norm(String(args.path));
      if (state.files.has(path)) {
        return { size: state.files.get(path)!.length, mtimeMs: 1, isFile: true, isDirectory: false, isSymlink: false };
      }
      if (state.dirs.has(path)) {
        return { size: 0, mtimeMs: 1, isFile: false, isDirectory: true, isSymlink: false };
      }
      return null;
    },
    create_dir: (args) => addDir(norm(String(args.path))),
    remove_file: (args) => state.files.delete(norm(String(args.path))),
    git_source_pull: () => undefined,
    git_source_clone: () => undefined,
    git_source_head: () => state.head,
    git_source_diff: (args) => state.diff[`${args.from}..${args.to}`] ?? [],
    git_status: () => ({ branch: 'main', dirty: 0 }),
    copy_dir: (args) => {
      const from = norm(String(args.from));
      const to = norm(String(args.to));
      if (args.replace) {
        for (const key of [...state.files.keys()]) if (key.startsWith(`${to}\\`)) state.files.delete(key);
      }
      for (const [key, value] of [...state.files]) {
        if (key.startsWith(`${from}\\`)) {
          const next = `${to}${key.slice(from.length)}`;
          addDir(parent(next));
          state.files.set(next, value);
        }
      }
      return { files: 1 };
    },
  };
  return { state, norm, addDir, handlers };
});

vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (cmd: string, args: Record<string, unknown> = {}) => {
    backend.state.calls.push(cmd);
    const handler = backend.handlers[cmd];
    if (!handler) throw new Error(`unhandled command: ${cmd}`);
    return handler(args);
  },
}));

import {
  addSource,
  assertDesktopGitUrl,
  confirmImport,
  confirmReview,
  loadReview,
  loadSourceContext,
  pullDueSources,
  pullSource,
  removeSource,
  saveTargetRepo,
} from '../src/features/sources/service';

const URL = 'https://github.com/a/skills.git';
const ID = sourceIdFor(URL);
const MANAGE = 'C:\\Users\\dev\\.manage-skills';
const CACHE = `${MANAGE}\\cache\\sources\\${ID}`;
const SKILL = `${CACHE}\\skills\\alpha\\SKILL.md`;

function skillFile(body: string): string {
  return `---\nname: alpha\ndescription: alpha\n---\n\n${body}\n`;
}

beforeEach(() => {
  backend.state.files.clear();
  backend.state.dirs.clear();
  backend.state.head = 'head1';
  backend.state.diff = {};
  backend.state.calls = [];
  backend.state.files.set(SKILL, skillFile('v1'));
  backend.addDir(`${CACHE}\\skills\\alpha`);
});

describe('桌面源服务', () => {
  it('添加源后进入待确认，确认后写入索引', async () => {
    const summary = await addSource(URL, 'A');
    expect(summary.id).toBe(ID);
    expect(summary.skills).toBe(1);
    expect(summary.state?.confirmed).toBe(false);

    const ctx = await loadSourceContext();
    expect(ctx.sources[0]?.url).toBe(URL);
    expect(ctx.state.sources[ID]?.confirmed).toBe(false);

    const records = await confirmImport(ID);
    expect(records.find((item) => item.sourceId === ID)?.unreviewed).toBe(false);
  });

  it('拉取后标未审，审阅确认后清零，跳过的保持未审', async () => {
    await addSource(URL);
    await confirmImport(ID);

    backend.state.files.set(SKILL, skillFile('v2'));
    backend.state.head = 'head2';
    backend.state.diff = { 'head1..head2': ['skills/alpha/SKILL.md'] };
    const pulled = await pullSource({ url: URL });
    expect(pulled.ok).toBe(true);

    const review = await loadReview(ID);
    expect(review.changes).toHaveLength(1);
    expect(review.changes[0]?.change).toBe('modified');

    await confirmReview(ID, []);
    const reviewed = await loadReview(ID);
    expect(reviewed.changes).toHaveLength(0);

    backend.state.files.set(SKILL, skillFile('v3'));
    backend.state.head = 'head3';
    backend.state.diff = { 'head2..head3': ['skills/alpha/SKILL.md'] };
    await pullSource({ url: URL });
    await confirmReview(ID, ['skills/alpha']);
    const index = JSON.parse(
      backend.state.files.get(`${MANAGE}\\index.json`) ?? '{}',
    ) as { skills?: Array<{ sourceId?: string; unreviewed?: boolean }> };
    expect(index.skills?.find((item) => item.sourceId === ID)?.unreviewed).toBe(true);
  });

  it('到期拉取按 lastSuccessAt 过滤', async () => {
    await addSource(URL);
    await confirmImport(ID);
    expect((await pullDueSources(false)).map((item) => item.id)).toEqual([]);

    const statePath = `${MANAGE}\\sources-state.json`;
    const state = JSON.parse(backend.state.files.get(statePath) ?? '{}') as {
      sources: Record<string, { lastSuccessAt?: string }>;
    };
    state.sources[ID]!.lastSuccessAt = '2000-01-01T00:00:00.000Z';
    backend.state.files.set(statePath, JSON.stringify(state));

    const outcomes = await pullDueSources(false);
    expect(outcomes.map((item) => item.id)).toEqual([ID]);
  });

  it('桌面端拒绝 file:// 与非法源地址，不写配置、不调用 git', async () => {
    const badUrls = ['file:///C:/secret-repo', '--upload-pack=x', 'foo://x/y'];
    for (const bad of badUrls) {
      expect(() => assertDesktopGitUrl(bad)).toThrow('不是合法的 git 地址');
      await expect(addSource(bad)).rejects.toThrow('不是合法的 git 地址');
    }
    expect(backend.state.calls.filter((cmd) => cmd.startsWith('git_'))).toEqual([]);
    expect(backend.state.calls).not.toContain('write_text_file_atomic');
    expect(backend.state.files.has(`${MANAGE}\\config.json`)).toBe(false);
  });

  it('桌面端拒绝 file:// 目标仓库且不写配置', async () => {
    for (const bad of ['file:///C:/secret-repo', '--upload-pack=x', 'foo://x/y']) {
      await expect(saveTargetRepo(bad)).rejects.toThrow('不是合法的 git 地址');
    }
    expect(backend.state.files.has(`${MANAGE}\\config.json`)).toBe(false);
    expect(backend.state.calls.filter((cmd) => cmd.startsWith('git_'))).toEqual([]);

    const saved = await saveTargetRepo('https://github.com/a/hub.git', ' C:\\Users\\dev\\hub ');
    expect(saved.url).toBe('https://github.com/a/hub.git');
    expect(saved.localPath).toBe('C:\\Users\\dev\\hub');
  });

  it('移除源后索引条目标记 stale', async () => {
    await addSource(URL);
    await confirmImport(ID);
    await removeSource(ID);
    const ctx = await loadSourceContext();
    expect(ctx.sources).toHaveLength(0);
    const files = backend.state.files.get(`${MANAGE}\\index.json`) ?? '{}';
    const index = JSON.parse(files) as { skills?: Array<{ sourceId?: string; stale?: boolean }> };
    expect(index.skills?.find((item) => item.sourceId === ID)?.stale).toBe(true);
  });
});