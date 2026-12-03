import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cosineSimilarity } from '@manage-skills/core';
import { createLocalEncoder } from '../src/io/local-embedding.js';

const modelDir = join(process.cwd(), 'models', 'bge-small-zh-v1.5');
const available = existsSync(join(modelDir, 'config.json'));

describe.skipIf(!available)('本机编码器（真实模型）', () => {
  it('返回 512 维向量并区分语义', async () => {
    const encoder = await createLocalEncoder('bge-small-zh-v1.5');
    const [a, b, c] = await encoder.embed([
      '合同履约供应商评估规范',
      '供应商合同履约评价要求',
      '天气与旅行摄影指南',
    ]);
    expect(a).toHaveLength(512);
    expect(cosineSimilarity(a!, b!)).toBeGreaterThan(0.85);
    expect(cosineSimilarity(a!, b!)).toBeGreaterThan(cosineSimilarity(a!, c!));
  }, 120_000);
});