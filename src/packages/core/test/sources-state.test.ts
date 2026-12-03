import { describe, expect, it } from 'vitest';
import {
  getSourceState,
  loadSourcesState,
  markSkillsReviewed,
  removeSourceState,
  updateSourceState,
} from '../src/index.js';
import { createMemoryFs } from './helpers/memory-fs.js';

const STATE = '/home/dev/.manage-skills/sources-state.json';

describe('源状态存储', () => {
  it('文件不存在时返回空状态', async () => {
    const memory = createMemoryFs();
    const loaded = await loadSourcesState(memory.fs, STATE);
    expect(loaded.error).toBeUndefined();
    expect(loaded.state).toEqual({ version: 1, sources: {} });
  });

  it('首次更新创建源状态', async () => {
    const memory = createMemoryFs();
    const state = await updateSourceState(memory.fs, STATE, 'src-a', {
      confirmed: true,
      pending: { skillCount: 3, license: 'MIT' },
    });
    expect(state.confirmed).toBe(true);
    expect(state.pending).toEqual({ skillCount: 3, license: 'MIT' });

    const loaded = await getSourceState(memory.fs, STATE, 'src-a');
    expect(loaded?.confirmed).toBe(true);
  });

  it('文件损坏时拒绝覆盖原文件', async () => {
    const memory = createMemoryFs({ [STATE]: '{bad json' });
    const loaded = await loadSourcesState(memory.fs, STATE);
    expect(loaded.error).toContain('读取失败');
    await expect(
      updateSourceState(memory.fs, STATE, 'src-a', { confirmed: true }),
    ).rejects.toThrow('已取消写入');
    expect(memory.files.get(STATE)).toBe('{bad json');
  });

  it('跳过技能时保留其 reviewedCommit', async () => {
    const memory = createMemoryFs();
    await updateSourceState(memory.fs, STATE, 'src-a', {
      confirmed: true,
      skills: { 'a/SKILL.md': { hash: 'h1', reviewedCommit: 'c1' } },
    });

    await markSkillsReviewed(memory.fs, STATE, 'src-a', {
      'b/SKILL.md': { hash: 'h2', reviewedCommit: 'c2' },
    });

    const state = await getSourceState(memory.fs, STATE, 'src-a');
    expect(state?.skills['a/SKILL.md']).toEqual({ hash: 'h1', reviewedCommit: 'c1' });
    expect(state?.skills['b/SKILL.md']).toEqual({ hash: 'h2', reviewedCommit: 'c2' });
  });

  it('移除源状态后不再返回', async () => {
    const memory = createMemoryFs();
    await updateSourceState(memory.fs, STATE, 'src-a', { confirmed: true });
    await removeSourceState(memory.fs, STATE, 'src-a');
    expect(await getSourceState(memory.fs, STATE, 'src-a')).toBeNull();
  });
});