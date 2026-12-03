import { describe, expect, it, vi } from 'vitest';
import {
  buildEmbeddingText,
  cosineSimilarity,
  createConfiguredProvider,
  ensureVectors,
  getEmbeddingConfig,
  OpenAIEmbeddingProvider,
  probeEmbeddingDimension,
  truncateToTokenBudget,
  type EmbeddingProvider,
  type SkillRecord,
} from '../src/index.js';
import { createMemoryFs } from './helpers/memory-fs.js';

function record(path: string, hash: string, name = 'alpha'): SkillRecord {
  return {
    id: path,
    instanceId: 'x',
    agent: 'claude-code',
    root: '/root',
    path,
    relativePath: `${name}/SKILL.md`,
    hash,
    size: 1,
    mtimeMs: 1,
    frontmatter: { name, description: `${name} 描述` },
    status: 'ok',
  };
}

function skillFile(name: string, body: string): string {
  return `---\nname: ${name}\ndescription: ${name} 描述\n---\n\n${body}\n`;
}

describe('嵌入文本预处理', () => {
  it('默认只发名称与描述，sendBody 才追加正文', () => {
    const item = record('/a/SKILL.md', 'h', 'alpha');
    expect(buildEmbeddingText(item, '正文内容')).toBe('alpha\n\nalpha 描述');
    expect(buildEmbeddingText(item, '正文内容', { sendBody: true })).toContain('正文内容');
  });

  it('按 token 预算截断', () => {
    const text = '中文'.repeat(1000);
    expect(truncateToTokenBudget(text, 10).length).toBeLessThanOrEqual(10);
  });

  it('余弦相似度', () => {
    expect(cosineSimilarity([1, 0], [1, 0])).toBeCloseTo(1);
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0);
    expect(cosineSimilarity([0, 0], [1, 0])).toBe(0);
  });
});

describe('提供方创建', () => {
  it('本机未提供编码器时抛错', async () => {
    await expect(createConfiguredProvider(getEmbeddingConfig({}))).rejects.toThrow('本地嵌入模型不可用');
  });

  it('本机编码器可用', async () => {
    const provider = await createConfiguredProvider(getEmbeddingConfig({}), {
      localEncoder: { modelId: 'm', dimension: 2, embed: async (texts) => texts.map(() => [1, 0]) },
    });
    expect(await probeEmbeddingDimension(provider)).toBe(2);
  });

  it('远程未启用时抛错', async () => {
    const config = getEmbeddingConfig({ embedding: { provider: 'remote' } });
    await expect(createConfiguredProvider(config)).rejects.toThrow('远程嵌入未启用');
  });
});

describe('OpenAI 兼容客户端', () => {
  it('批量请求并解析向量', async () => {
    const calls: unknown[] = [];
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { input: string[] };
      calls.push(body);
      return new Response(
        JSON.stringify({ data: body.input.map((_, index) => ({ embedding: [index, 1], index })) }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as unknown as typeof fetch;
    const provider = new OpenAIEmbeddingProvider({
      baseUrl: 'https://example.com/v1',
      model: 'm',
      batchSize: 2,
      fetchImpl,
    });
    const vectors = await provider.embed(['a', 'b', 'c']);
    expect(vectors).toEqual([[0, 1], [1, 1], [0, 1]]);
    expect(calls).toHaveLength(2);
    expect(provider.dimension).toBe(2);
  });

  it('429 重试后成功', async () => {
    let count = 0;
    const fetchImpl = (async () => {
      count += 1;
      if (count === 1) return new Response('rate limited', { status: 429 });
      return new Response(JSON.stringify({ data: [{ embedding: [1, 2], index: 0 }] }), { status: 200 });
    }) as unknown as typeof fetch;
    const provider = new OpenAIEmbeddingProvider({
      baseUrl: 'https://example.com/v1',
      model: 'm',
      fetchImpl,
    });
    await expect(provider.embed(['a'])).resolves.toEqual([[1, 2]]);
    expect(count).toBe(2);
  });

  it('返回数量不一致时报错', async () => {
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ data: [] }), { status: 200 })) as unknown as typeof fetch;
    const provider = new OpenAIEmbeddingProvider({
      baseUrl: 'https://example.com/v1',
      model: 'm',
      fetchImpl,
    });
    await expect(provider.embed(['a'])).rejects.toThrow('数量不一致');
  });
});

describe('增量向量', () => {
  const PATH = '/a/SKILL.md';
  const provider: EmbeddingProvider = {
    modelId: 'fake',
    embed: vi.fn(async (texts: string[]) => texts.map(() => [1, 0])),
  };

  it('首次嵌入，hash 未变复用，变化后重算', async () => {
    const memory = createMemoryFs({ [PATH]: skillFile('alpha', '正文') });
    const first = await ensureVectors({
      fs: memory.fs,
      records: [record(PATH, 'h1')],
      provider,
      providerKind: 'local',
      storeDir: '/v',
    });
    expect(first.embedded).toBe(1);
    expect(first.reused).toBe(0);

    const second = await ensureVectors({
      fs: memory.fs,
      records: [record(PATH, 'h1')],
      provider,
      providerKind: 'local',
      storeDir: '/v',
    });
    expect(second.embedded).toBe(0);
    expect(second.reused).toBe(1);

    const third = await ensureVectors({
      fs: memory.fs,
      records: [record(PATH, 'h2')],
      provider,
      providerKind: 'local',
      storeDir: '/v',
    });
    expect(third.embedded).toBe(1);
  });

  it('维度变化时使用新索引文件', async () => {
    const memory = createMemoryFs({ [PATH]: skillFile('alpha', '正文') });
    await ensureVectors({
      fs: memory.fs,
      records: [record(PATH, 'h1')],
      provider,
      providerKind: 'local',
      storeDir: '/v',
    });
    const other: EmbeddingProvider = {
      modelId: 'fake',
      embed: async (texts) => texts.map(() => [1, 0, 0]),
    };
    const result = await ensureVectors({
      fs: memory.fs,
      records: [record(PATH, 'h1')],
      provider: other,
      providerKind: 'local',
      storeDir: '/v',
    });
    expect(result.dimension).toBe(3);
    expect(result.indexPath).toContain('-3.jsonl');
  });
});
describe('增量嵌入性能', () => {
  it('500 份技能首次嵌入，二次运行零重算', async () => {
    const files: Record<string, string> = {};
    const records: SkillRecord[] = [];
    const body = '合同履约供应商评估规范。'.repeat(120);
    for (let i = 0; i < 500; i += 1) {
      const path = `/skills/s${i}/SKILL.md`;
      files[path] = skillFile(`s${i}`, `${body}${i}`);
      records.push(record(path, `h${i}`, `s${i}`));
    }
    const memory = createMemoryFs(files);
    const provider: EmbeddingProvider = {
      modelId: 'perf',
      embed: async (texts) => texts.map((text) => [text.length % 97, 1, 0]),
    };

    const startFirst = Date.now();
    const first = await ensureVectors({
      fs: memory.fs,
      records,
      provider,
      providerKind: 'local',
      storeDir: '/vectors',
      batchSize: 16,
    });
    const firstMs = Date.now() - startFirst;
    expect(first.embedded).toBe(500);

    const startSecond = Date.now();
    const second = await ensureVectors({
      fs: memory.fs,
      records,
      provider,
      providerKind: 'local',
      storeDir: '/vectors',
      batchSize: 16,
    });
    const secondMs = Date.now() - startSecond;
    expect(second.embedded).toBe(0);
    expect(second.reused).toBe(500);
    console.log(`[bench] 首次嵌入 ${firstMs}ms，增量复用 ${secondMs}ms`);
    expect(secondMs).toBeLessThan(firstMs);
  }, 60_000);
});

describe('远程外发范围', () => {
  it('sendBody=false 时只发送名称与描述', async () => {
    const seen: string[] = [];
    const provider: EmbeddingProvider = {
      modelId: 'privacy',
      embed: async (texts) => {
        seen.push(...texts);
        return texts.map(() => [1, 0]);
      },
    };
    const memory = createMemoryFs({
      '/secret/SKILL.md': '---\nname: secret\ndescription: 对外描述\n---\n\n内部机密正文\n',
    });
    await ensureVectors({
      fs: memory.fs,
      records: [record('/secret/SKILL.md', 'h', 'secret')],
      provider,
      providerKind: 'remote',
      sendBody: false,
    });
    expect(seen.join('\n')).toContain('secret 描述');
    expect(seen.join('\n')).not.toContain('内部机密正文');
  });
});
