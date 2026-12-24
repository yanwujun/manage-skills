import { describe, expect, it } from 'vitest';
import {
  addScanRoot,
  getEmbeddingConfig,
  getSourcesConfig,
  getTargetRepoConfig,
  loadConfig,
  removeScanRoot,
  updateEmbeddingConfig,
  updateSourcesConfig,
  updateTargetRepoConfig,
  type ManageSkillsConfig,
} from '../src/index.js';
import { createMemoryFs } from './helpers/memory-fs.js';

const CONFIG = '/home/dev/.manage-skills/config.json';

describe('源仓库配置', () => {
  it('过滤缺少 url、非法 URL 与重复项，并补齐默认值', () => {
    const sources = getSourcesConfig({
      sources: [
        { url: 'https://github.com/a/skills.git', label: 'A' },
        { url: 'https://github.com/a/skills.git', label: '重复' },
        { url: 'not-a-url' },
        { url: '   ' },
        { url: 'git@github.com:b/skills.git', enabled: false, maxSkills: 200 },
        { url: 'file:///tmp/local-repo' },
      ],
    });

    expect(sources).toHaveLength(3);
    expect(sources[0]).toEqual({ url: 'https://github.com/a/skills.git', label: 'A' });
    expect(sources[1]).toEqual({
      url: 'git@github.com:b/skills.git',
      enabled: false,
      maxSkills: 200,
    });
    expect(sources[2]).toEqual({ url: 'file:///tmp/local-repo' });
  });

  it('非法 maxSkills 被丢弃', () => {
    const sources = getSourcesConfig({
      sources: [{ url: 'https://github.com/a/skills.git', maxSkills: 0 }],
    });
    expect(sources).toEqual([{ url: 'https://github.com/a/skills.git' }]);
  });

  it('目标仓库缺失或 URL 非法时返回 null', () => {
    expect(getTargetRepoConfig({})).toBeNull();
    expect(getTargetRepoConfig({ targetRepo: { url: 'bad' } })).toBeNull();
    expect(getTargetRepoConfig({ targetRepo: { url: 'https://github.com/me/hub.git' } })).toEqual({
      url: 'https://github.com/me/hub.git',
    });
    expect(
      getTargetRepoConfig({
        targetRepo: { url: 'https://github.com/me/hub.git', localPath: '/data/hub' },
      }),
    ).toEqual({ url: 'https://github.com/me/hub.git', localPath: '/data/hub' });
  });
});

describe('源仓库配置写入', () => {
  it('写回时保留其它字段', async () => {
    const original = {
      scanRoots: [{ path: '/custom/skills' }],
      similarity: { showThreshold: 0.7 },
    };
    const memory = createMemoryFs({ [CONFIG]: JSON.stringify(original) });

    const saved = await updateSourcesConfig(memory.fs, CONFIG, [
      { url: 'https://github.com/a/skills.git' },
    ]);
    expect(saved).toEqual([{ url: 'https://github.com/a/skills.git' }]);

    const config = JSON.parse(memory.files.get(CONFIG) ?? '{}') as Record<string, unknown>;
    expect(config['scanRoots']).toEqual(original.scanRoots);
    expect(config['similarity']).toEqual(original.similarity);
    expect(config['sources']).toEqual([{ url: 'https://github.com/a/skills.git' }]);
  });

  it('目标仓库写回与移除', async () => {
    const memory = createMemoryFs({ [CONFIG]: JSON.stringify({ exclude: ['/x'] }) });
    const target = await updateTargetRepoConfig(memory.fs, CONFIG, {
      url: 'https://github.com/me/hub.git',
    });
    expect(target).toEqual({ url: 'https://github.com/me/hub.git' });

    const removed = await updateTargetRepoConfig(memory.fs, CONFIG, null);
    expect(removed).toBeNull();
    const config = JSON.parse(memory.files.get(CONFIG) ?? '{}') as Record<string, unknown>;
    expect(config['targetRepo']).toBeUndefined();
    expect(config['exclude']).toEqual(['/x']);
  });

  it('配置损坏时拒绝覆盖', async () => {
    const memory = createMemoryFs({ [CONFIG]: '{bad json' });
    await expect(
      updateSourcesConfig(memory.fs, CONFIG, [{ url: 'https://github.com/a/skills.git' }]),
    ).rejects.toThrow('已取消写入');
    expect((await loadConfig(memory.fs, CONFIG)).error).toContain('解析失败');
    expect(memory.files.get(CONFIG)).toBe('{bad json');
  });
});
describe('向量配置', () => {
  it('缺省本机模型、远程关闭', () => {
    const cfg = getEmbeddingConfig({});
    expect(cfg.provider).toBe('local');
    expect(cfg.local.model).toBe('bge-small-zh-v1.5');
    expect(cfg.remote.enabled).toBe(false);
    expect(cfg.remote.sendBody).toBe(false);
    expect(cfg.vectorThreshold).toBe(0.92);
  });

  it('规范化数值与远程字段', () => {
    const cfg = getEmbeddingConfig({
      embedding: {
        provider: 'remote',
        remote: { enabled: true, baseUrl: ' https://x/v1 ', model: 'm', sendBody: true, batchSize: 999 },
        vectorThreshold: 5,
        topK: 0,
      },
    });
    expect(cfg.provider).toBe('remote');
    expect(cfg.remote.baseUrl).toBe('https://x/v1');
    expect(cfg.remote.batchSize).toBe(128);
    expect(cfg.vectorThreshold).toBe(1);
    expect(cfg.topK).toBe(1);
  });

  it('检测明文 apiKey 并标记忽略，不进入归一化结果', () => {
    const cfg = getEmbeddingConfig({
      embedding: {
        provider: 'remote',
        remote: {
          enabled: true,
          baseUrl: 'https://x/v1',
          apiKey: 'sk-plaintext-secret',
          apiKeyRef: 'embedding-key',
        },
      },
    } as unknown as ManageSkillsConfig);

    expect(cfg.remote.plaintextApiKeyIgnored).toBe(true);
    expect(cfg.remote.apiKeyRef).toBe('embedding-key');
    expect('apiKey' in cfg.remote).toBe(false);
  });

  it('未出现明文 apiKey 时不做提示', () => {
    expect(getEmbeddingConfig({}).remote.plaintextApiKeyIgnored).toBe(false);
    expect(
      getEmbeddingConfig({
        embedding: { remote: { apiKeyRef: 'embedding-key' } },
      }).remote.plaintextApiKeyIgnored,
    ).toBe(false);
  });

  it('更新时保留其它字段并深合并 remote', async () => {
    const memory = createMemoryFs({
      [CONFIG]: JSON.stringify({ exclude: ['/x'], embedding: { provider: 'local', remote: { baseUrl: 'a' } } }),
    });
    await updateEmbeddingConfig(memory.fs, CONFIG, { provider: 'remote', remote: { enabled: true } });
    const saved = JSON.parse(memory.files.get(CONFIG) ?? '{}') as Record<string, unknown>;
    expect(saved['exclude']).toEqual(['/x']);
    expect((saved['embedding'] as Record<string, unknown>)['provider']).toBe('remote');
    expect((saved['embedding'] as { remote: Record<string, unknown> }).remote).toMatchObject({
      baseUrl: 'a',
      enabled: true,
    });
  });
});

describe('共享扫描根', () => {
  it('追加扫描根并保留其它字段', async () => {
    const memory = createMemoryFs({ [CONFIG]: JSON.stringify({ exclude: ['/x'] }) });
    const roots = await addScanRoot(memory.fs, CONFIG, {
      path: '/home/dev/.agents/skills',
      agent: 'custom',
      label: '共享技能目录',
    });

    expect(roots).toEqual([
      { path: '/home/dev/.agents/skills', agent: 'custom', label: '共享技能目录' },
    ]);
    const saved = JSON.parse(memory.files.get(CONFIG) ?? '{}') as Record<string, unknown>;
    expect(saved['exclude']).toEqual(['/x']);
    expect(saved['scanRoots']).toEqual(roots);
  });

  it('重复添加同一路径不写入重复项', async () => {
    const memory = createMemoryFs({
      [CONFIG]: JSON.stringify({
        scanRoots: [{ path: '/data/skills', agent: 'custom' }],
      }),
    });
    const roots = await addScanRoot(memory.fs, CONFIG, { path: '/data/skills' });
    expect(roots).toHaveLength(1);
    expect(roots[0]).toEqual({ path: '/data/skills', agent: 'custom' });
  });

  it('移除扫描根并写回', async () => {
    const memory = createMemoryFs({
      [CONFIG]: JSON.stringify({
        scanRoots: [{ path: '/data/a' }, { path: '/data/b' }],
      }),
    });
    const roots = await removeScanRoot(memory.fs, CONFIG, '/data/a');
    expect(roots).toEqual([{ path: '/data/b' }]);
    const saved = JSON.parse(memory.files.get(CONFIG) ?? '{}') as Record<string, unknown>;
    expect(saved['scanRoots']).toEqual([{ path: '/data/b' }]);
  });

  it('移除不存在的路径不改写文件', async () => {
    const raw = JSON.stringify({ scanRoots: [{ path: '/data/a' }] });
    const memory = createMemoryFs({ [CONFIG]: raw });
    const roots = await removeScanRoot(memory.fs, CONFIG, '/data/missing');
    expect(roots).toEqual([{ path: '/data/a' }]);
    expect(memory.files.get(CONFIG)).toBe(raw);
  });

  it('配置损坏时拒绝写入', async () => {
    const memory = createMemoryFs({ [CONFIG]: '{broken' });
    await expect(addScanRoot(memory.fs, CONFIG, { path: '/data/a' })).rejects.toThrow(
      /解析失败/,
    );
    expect(memory.files.get(CONFIG)).toBe('{broken');
  });
});
