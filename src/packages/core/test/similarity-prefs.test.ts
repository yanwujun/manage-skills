import { describe, expect, it } from 'vitest';
import {
  computeSimilarity,
  getSimilarityPrefs,
  loadConfig,
  similarityPairKey,
  sha256Hex,
  updateSimilarityPrefs,
  utf8Encode,
  type SkillRecord,
} from '../src/index.js';
import { createMemoryFs } from './helpers/memory-fs.js';

const CONFIG = '/home/dev/.manage-skills/config.json';
const BODY = '合同履约供应商评估采购目录质量控制规范要求';

function record(path: string, body: string): SkillRecord {
  return {
    id: `claude:${path}`,
    instanceId: 'claude',
    agent: 'claude-code',
    root: '/skills',
    path,
    relativePath: path.replace(/^\//, ''),
    hash: sha256Hex(utf8Encode(body)),
    size: body.length,
    mtimeMs: 1000,
    frontmatter: { name: path.replace(/^\//, '') },
    status: 'ok',
  };
}

function skillFile(body: string): string {
  return `---\nname: x\n---\n\n${body}`;
}

describe('共享配置读取', () => {
  it('config.json 不存在时返回空配置且无错误', async () => {
    const memory = createMemoryFs();
    const loaded = await loadConfig(memory.fs, CONFIG);
    expect(loaded.config).toEqual({});
    expect(loaded.error).toBeUndefined();
  });

  it('config.json 解析失败时返回错误，updateSimilarityPrefs 拒绝覆盖原文件', async () => {
    const memory = createMemoryFs({ [CONFIG]: '{bad json' });
    const loaded = await loadConfig(memory.fs, CONFIG);
    expect(loaded.error).toContain('解析失败');
    await expect(updateSimilarityPrefs(memory.fs, CONFIG, { showThreshold: 0.7 })).rejects.toThrow(
      '已取消写入',
    );
    expect(memory.writes).toHaveLength(0);
    expect(memory.files.get(CONFIG)).toBe('{bad json');
  });

  it('getSimilarityPrefs 规范化：去重、排序、阈值夹取与默认值', () => {
    expect(getSimilarityPrefs({})).toEqual({ ignoredPairs: [], showThreshold: 0.6 });
    expect(
      getSimilarityPrefs({
        similarity: { ignoredPairs: ['b|c', 'a|b', 'a|b', 42 as unknown as string], showThreshold: 5 },
      }),
    ).toEqual({ ignoredPairs: ['a|b', 'b|c'], showThreshold: 1 });
    expect(getSimilarityPrefs({ similarity: { showThreshold: 0 } }).showThreshold).toBe(0.1);
  });
});

describe('共享配置写入', () => {
  it('更新偏好时保留 scanRoots、exclude、evalRunner 等其它字段', async () => {
    const original = {
      scanRoots: [{ path: '/custom/skills', agent: 'custom' }],
      exclude: ['/home/dev/.cursor/skills/legacy'],
      evalRunner: { command: 'claude', args: ['-p'] },
    };
    const memory = createMemoryFs({ [CONFIG]: JSON.stringify(original) });

    const prefs = await updateSimilarityPrefs(memory.fs, CONFIG, {
      ignoredPairs: [similarityPairKey('a', 'b')],
      showThreshold: 0.75,
    });
    expect(prefs).toEqual({ ignoredPairs: ['a|b'], showThreshold: 0.75 });

    const saved = JSON.parse(memory.files.get(CONFIG) ?? '{}') as Record<string, unknown>;
    expect(saved['scanRoots']).toEqual(original.scanRoots);
    expect(saved['exclude']).toEqual(original.exclude);
    expect(saved['evalRunner']).toEqual(original.evalRunner);
    expect(saved['similarity']).toEqual({ ignoredPairs: ['a|b'], showThreshold: 0.75 });
  });

  it('similarityPairKey 与顺序无关', () => {
    expect(similarityPairKey('x', 'y')).toBe(similarityPairKey('y', 'x'));
  });
});

describe('相似度偏好影响计算结果', () => {
  const A = '/a/SKILL.md';
  const B = '/b/SKILL.md';
  const records = [record(A, BODY), record(B, BODY)];
  const files = { [A]: skillFile(BODY), [B]: skillFile(BODY) };

  it('基线：两份相同技能形成一组', async () => {
    const memory = createMemoryFs(files);
    const result = await computeSimilarity(memory.fs, records);
    expect(result.groups).toHaveLength(1);
  });

  it('忽略对生效：标记后该对不再出现在分组中', async () => {
    const memory = createMemoryFs(files);
    const key = similarityPairKey(records[0]!.path, records[1]!.path);
    const result = await computeSimilarity(memory.fs, records, { ignoredPairs: [key] });
    expect(result.groups).toHaveLength(0);
  });

  it('缓存随偏好失效：忽略对变化后重新计算，而不是返回旧缓存', async () => {
    const memory = createMemoryFs(files);
    const cachePath = '/home/dev/.manage-skills/similarity.json';

    const first = await computeSimilarity(memory.fs, records, { cachePath });
    expect(first.cached).toBe(false);
    expect(first.groups).toHaveLength(1);

    const second = await computeSimilarity(memory.fs, records, { cachePath });
    expect(second.cached).toBe(true);

    const key = similarityPairKey(records[0]!.path, records[1]!.path);
    const third = await computeSimilarity(memory.fs, records, { cachePath, ignoredPairs: [key] });
    expect(third.cached).toBe(false);
    expect(third.groups).toHaveLength(0);
  });

  it('阈值变化同样使缓存失效', async () => {
    const memory = createMemoryFs(files);
    const cachePath = '/home/dev/.manage-skills/similarity.json';
    await computeSimilarity(memory.fs, records, { cachePath });
    const changed = await computeSimilarity(memory.fs, records, { cachePath, showThreshold: 0.9 });
    expect(changed.cached).toBe(false);
  });
});
