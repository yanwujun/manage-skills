import { describe, expect, it } from 'vitest';
import { aggregateTerms, tokenize, type InsightDoc } from '../src/features/insights/terms';

describe('tokenize', () => {
  it('英文按整词小写，忽略代码块与 URL', () => {
    const tokens = tokenize('Deploy the service via https://example.com\n```\nconst hidden=1\n```\nKubernetes');
    expect(tokens).toContain('deploy');
    expect(tokens).toContain('kubernetes');
    expect(tokens).not.toContain('hidden');
    expect(tokens.join(' ')).not.toContain('example');
  });

  it('中文按词切分，不产生单字碎片', () => {
    const tokens = tokenize('合同评审流程');
    expect(tokens).toEqual(expect.arrayContaining(['合同', '评审', '流程']));
    expect(tokens.every((token) => token.length >= 2)).toBe(true);
  });
});

describe('aggregateTerms', () => {
  const doc = (text: string, source: InsightDoc['source'] = 'skills'): InsightDoc => ({ source, text });

  it('过滤停用词与低频词', () => {
    const terms = aggregateTerms([doc('技能 技能 技能 使用 使用 测试 测试')], { minCount: 2 });
    const names = terms.map((term) => term.term);
    expect(names).not.toContain('技能');
    expect(names).not.toContain('使用');
    expect(names).toContain('测试');
  });

  it('单文档内同一词最多计 perDocCap 次', () => {
    const terms = aggregateTerms([doc('部署 '.repeat(30))], { minCount: 1, perDocCap: 3 });
    expect(terms[0]?.term).toBe('部署');
    expect(terms[0]?.count).toBe(3);
  });

  it('跨文档累计并记录来源分布', () => {
    const terms = aggregateTerms(
      [
        doc('合同评审', 'skills'),
        doc('合同评审', 'commands'),
        doc('合同评审', 'memory'),
      ],
      { minCount: 1 },
    );
    const contract = terms.find((term) => term.term === '合同');
    expect(contract?.docs).toBe(3);
    expect(contract?.bySource).toEqual({ skills: 1, commands: 1, memory: 1 });
  });

  it('按词频降序并截断到 maxTerms', () => {
    const terms = aggregateTerms([doc('合同 合同 合同 评审 评审 流程')], {
      minCount: 1,
      maxTerms: 2,
    });
    expect(terms).toHaveLength(2);
    expect(terms[0]?.term).toBe('合同');
  });
});