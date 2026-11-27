import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const CONFIG = 'C:\\Users\\dev\\.manage-skills\\config.json';

const memory = vi.hoisted(() => {
  const files = new Map<string, string>();
  const fakeFs = {
    async stat(path: string) {
      if (!files.has(path)) return null;
      return { size: files.get(path)!.length, mtimeMs: 1, isFile: true, isDirectory: false, isSymbolicLink: false };
    },
    async readTextFile(path: string) {
      return files.get(path) ?? '';
    },
    async readFile(path: string) {
      return new TextEncoder().encode(files.get(path) ?? '');
    },
    async readDir() {
      return [];
    },
    async writeTextFileAtomic(path: string, content: string) {
      files.set(path, content);
    },
    async mkdirp() {
      return undefined;
    },
    async removeFile(path: string) {
      files.delete(path);
    },
  };
  return { files, fakeFs };
});

vi.mock('../src/api/fs', () => ({
  appPaths: async () => ({
    home: 'C:\\Users\\dev',
    manageSkillsDir: 'C:\\Users\\dev\\.manage-skills',
    index: 'C:\\Users\\dev\\.manage-skills\\index.json',
    similarity: 'C:\\Users\\dev\\.manage-skills\\similarity.json',
    history: 'C:\\Users\\dev\\.manage-skills\\history.jsonl',
    config: 'C:\\Users\\dev\\.manage-skills\\config.json',
    desktopSettings: 'C:\\Users\\dev\\.manage-skills\\desktop-settings.json',
    version: '0.0.1',
  }),
}));

vi.mock('../src/api/adapter', () => ({
  createDesktopFs: () => memory.fakeFs,
}));

import { useUiStore } from '../src/store';
import { flushSharedPrefs, loadSharedPrefs, startSharedPrefsAutoSave } from '../src/features/settings/prefs-sync';

function savedConfig(): Record<string, unknown> {
  return JSON.parse(memory.files.get(CONFIG) ?? '{}') as Record<string, unknown>;
}

describe('共享相似度偏好同步（桌面端 ↔ config.json）', () => {
  let stopAutoSave: (() => void) | undefined;

  beforeEach(() => {
    memory.files.clear();
    useUiStore.setState({ ignoredPairs: [], similarityThreshold: 0.6, prefsError: '' });
  });

  afterEach(() => {
    stopAutoSave?.();
    stopAutoSave = undefined;
  });

  it('启动时载入 config.json 中的忽略对与阈值', async () => {
    memory.files.set(
      CONFIG,
      JSON.stringify({ scanRoots: [], similarity: { ignoredPairs: ['a|b'], showThreshold: 0.75 } }),
    );
    await loadSharedPrefs();
    const state = useUiStore.getState();
    expect(state.ignoredPairs).toEqual(['a|b']);
    expect(state.similarityThreshold).toBe(0.75);
    expect(state.prefsError).toBe('');
  });

  it('变更忽略对与阈值后自动写回，并保留 scanRoots 等其它字段', async () => {
    const original = { scanRoots: [{ path: 'D:\\custom', agent: 'custom' }] };
    memory.files.set(CONFIG, JSON.stringify(original));
    await loadSharedPrefs();
    stopAutoSave = startSharedPrefsAutoSave();

    useUiStore.getState().ignorePair('C:\\x\\SKILL.md', 'C:\\a\\SKILL.md');
    useUiStore.getState().setSimilarityThreshold(0.8);
    await flushSharedPrefs();

    const saved = savedConfig();
    expect(saved['scanRoots']).toEqual(original.scanRoots);
    expect(saved['similarity']).toEqual({
      ignoredPairs: ['C:\\a\\SKILL.md|C:\\x\\SKILL.md'],
      showThreshold: 0.8,
    });
  });

  it('撤销忽略后同步删除对应记录', async () => {
    memory.files.set(CONFIG, JSON.stringify({ similarity: { ignoredPairs: ['a|b'], showThreshold: 0.6 } }));
    await loadSharedPrefs();
    stopAutoSave = startSharedPrefsAutoSave();

    useUiStore.getState().unignorePair('a|b');
    await flushSharedPrefs();

    expect((savedConfig()['similarity'] as { ignoredPairs: string[] }).ignoredPairs).toEqual([]);
  });

  it('config.json 损坏时提示错误，且任何偏好变更都不会覆盖原文件', async () => {
    memory.files.set(CONFIG, '{broken');
    await loadSharedPrefs();
    expect(useUiStore.getState().prefsError).toContain('解析失败');

    stopAutoSave = startSharedPrefsAutoSave();
    useUiStore.getState().ignorePair('a', 'b');
    await flushSharedPrefs();

    expect(memory.files.get(CONFIG)).toBe('{broken');
  });
});
