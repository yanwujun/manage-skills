import { describe, expect, it } from 'vitest';
import {
  loadVectorIndex,
  saveVectorIndex,
  upsertVectorEntries,
  vectorIndexFileName,
  type VectorEntry,
} from '../src/index.js';
import { createMemoryFs } from './helpers/memory-fs.js';

const PATH = '/home/dev/.manage-skills/vectors/local-m-4.jsonl';

function entry(id: string, vector: number[], overrides: Partial<VectorEntry> = {}): VectorEntry {
  return {
    id,
    hash: `h-${id}`,
    model: 'm',
    dim: vector.length,
    vector,
    updatedAt: '2026-12-02T00:00:00.000Z',
    ...overrides,
  };
}

describe('向量索引文件名', () => {
  it('按 provider/model/dim 区分并清理非法字符', () => {
    expect(vectorIndexFileName('local', 'bge-small-zh-v1.5', 512)).toBe(
      'local-bge-small-zh-v1.5-512.jsonl',
    );
    expect(vectorIndexFileName('remote', 'text/embedding v3', 1024)).toBe(
      'remote-text-embedding-v3-1024.jsonl',
    );
  });
});

describe('向量索引读写', () => {
  it('写入后可读回', async () => {
    const memory = createMemoryFs();
    await saveVectorIndex(memory.fs, PATH, [entry('a', [1, 0]), entry('b', [0, 1])]);
    const loaded = await loadVectorIndex(memory.fs, PATH);
    expect(loaded.warnings).toEqual([]);
    expect(loaded.entries.get('a')?.vector).toEqual([1, 0]);
    expect(loaded.entries.size).toBe(2);
  });

  it('同 id 后写覆盖前写', async () => {
    const memory = createMemoryFs({
      [PATH]: `${JSON.stringify(entry('a', [1, 0]))}\n${JSON.stringify(entry('a', [0, 1]))}\n`,
    });
    const loaded = await loadVectorIndex(memory.fs, PATH);
    expect(loaded.entries.get('a')?.vector).toEqual([0, 1]);
  });

  it('坏行被跳过并给出告警', async () => {
    const memory = createMemoryFs({ [PATH]: `not json\n${JSON.stringify(entry('a', [1]))}\n` });
    const loaded = await loadVectorIndex(memory.fs, PATH);
    expect(loaded.entries.size).toBe(1);
    expect(loaded.warnings[0]).toContain('不是合法 JSON');
  });

  it('upsert 合并并重写文件', async () => {
    const memory = createMemoryFs({ [PATH]: `${JSON.stringify(entry('a', [1]))}\n` });
    const merged = await upsertVectorEntries(memory.fs, PATH, [entry('b', [2])]);
    expect([...merged.keys()].sort()).toEqual(['a', 'b']);
    const text = memory.files.get(PATH) ?? '';
    expect(text.trim().split('\n')).toHaveLength(2);
  });
});