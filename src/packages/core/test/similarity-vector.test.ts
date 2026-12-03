import { describe, expect, it } from 'vitest';
import {
  computeSimilarity,
  OpenAIEmbeddingProvider,
  sha256Hex,
  utf8Encode,
  type EmbeddingProvider,
  type SkillRecord,
} from '../src/index.js';
import { createMemoryFs } from './helpers/memory-fs.js';

const FILES: Record<string, string> = {
  '/skills/alpha/SKILL.md': '---\nname: alpha\ndescription: 合同评估\n---\n\n合同履约供应商评估规范\n',
  '/skills/beta/SKILL.md': '---\nname: beta\ndescription: 合同评估\n---\n\n合同履约供应商评估规范\n',
  '/skills/gamma/SKILL.md': '---\nname: gamma\ndescription: 语义相近\n---\n\n完全不同的文字内容\n',
  '/skills/delta/SKILL.md': '---\nname: delta\ndescription: 无关\n---\n\n天气与旅行摄影指南\n',
};

function record(path: string, name: string): SkillRecord {
  const content = FILES[path]!;
  return {
    id: path,
    instanceId: 'x',
    agent: 'claude-code',
    root: '/skills',
    path,
    relativePath: `${name}/SKILL.md`,
    hash: sha256Hex(utf8Encode(content)),
    size: content.length,
    mtimeMs: 1,
    frontmatter: { name, description: name },
    status: 'ok',
  };
}

const records = Object.keys(FILES).map((path) => record(path, path.split('/')[2]!));

const provider: EmbeddingProvider = {
  modelId: 'fake-2d',
  embed: async (texts) =>
    texts.map((text) =>
      text.includes('合同') || text.includes('alpha') || text.includes('beta')
        ? [1, 0]
        : text.includes('完全')
          ? [0.95, 0.05]
          : [0, 1],
    ),
};

describe('向量候选并集', () => {
  it('词法组保留，仅向量命中的进入 semanticGroups', async () => {
    const memory = createMemoryFs(FILES);
    const result = await computeSimilarity(memory.fs, records, {
      vector: { provider, threshold: 0.8, sendBody: true },
    });

    const lexical = result.groups.find((group) => group.members.includes('/skills/alpha/SKILL.md'));
    expect(lexical?.members).toContain('/skills/beta/SKILL.md');
    expect(lexical?.hasVector).toBe(true);
    expect(lexical?.pairs[0]?.vectorScore).toBeCloseTo(1);

    const semantic = result.semanticGroups?.find((group) =>
      group.members.includes('/skills/gamma/SKILL.md'),
    );
    expect(semantic).toBeDefined();
    expect(semantic?.hasLexical).toBe(false);
    expect(semantic?.hasVector).toBe(true);
    expect(semantic?.pairs.every((pair) => pair.signals === 'vector')).toBe(true);
    expect(result.vectorModel).toBe('fake-2d');
    expect(result.vectorDimension).toBe(2);
  });

  it('默认排序仍按词法分（语义组单独返回）', async () => {
    const memory = createMemoryFs(FILES);
    const result = await computeSimilarity(memory.fs, records, {
      vector: { provider, threshold: 0.8, sendBody: true },
    });
    expect(result.groups.every((group) => group.hasLexical)).toBe(true);
    expect(result.semanticGroups?.every((group) => !group.hasLexical)).toBe(true);
  });

  it('忽略对同时作用于向量候选', async () => {
    const memory = createMemoryFs(FILES);
    const result = await computeSimilarity(memory.fs, records, {
      ignoredPairs: [
        '/skills/alpha/SKILL.md|/skills/gamma/SKILL.md',
        '/skills/beta/SKILL.md|/skills/gamma/SKILL.md',
      ],
      vector: { provider, threshold: 0.8, sendBody: true },
    });
    expect(result.semanticGroups ?? []).toHaveLength(0);
  });

  it('向量不可用时退回词法并给出原因', async () => {
    const memory = createMemoryFs(FILES);
    const broken: EmbeddingProvider = {
      modelId: 'broken',
      embed: async () => {
        throw new Error('model missing');
      },
    };
    const result = await computeSimilarity(memory.fs, records, {
      vector: { provider: broken, threshold: 0.8 },
    });
    expect(result.vectorError).toContain('model missing');
    expect(result.groups.length).toBeGreaterThan(0);
    expect(result.semanticGroups).toBeUndefined();
  });
});
describe('远程端点端到端', () => {
  it('OpenAI 兼容端点返回的向量驱动语义分组，且默认不外发正文', async () => {
    const requests: Array<{ input: string[] }> = [];
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { input: string[] };
      requests.push(body);
      return new Response(
        JSON.stringify({
          data: body.input.map((text, index) => ({
            embedding: text.includes('alpha') || text.includes('beta') ? [1, 0] : [0.95, 0.05],
            index,
          })),
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;
    const provider = new OpenAIEmbeddingProvider({
      baseUrl: 'https://example.com/v1',
      model: 'remote-test',
      fetchImpl,
    });
    const memory = createMemoryFs(FILES);
    const result = await computeSimilarity(memory.fs, records, {
      vector: { provider, threshold: 0.8, sendBody: false },
    });

    expect(result.vectorModel).toBe('remote-test');
    expect(result.semanticGroups?.length).toBeGreaterThan(0);
    const sent = requests.flatMap((request) => request.input).join('\n');
    expect(sent).not.toContain('合同履约供应商评估规范');
    expect(sent).not.toContain('天气与旅行摄影指南');
  });
});
