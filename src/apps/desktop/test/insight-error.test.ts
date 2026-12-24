import { describe, expect, it } from 'vitest';
import { computeInsightError } from '../src/features/insights/insight-error';

describe('主题洞察错误态', () => {
  it('没有可读取文档时给出提示', () => {
    expect(computeInsightError([], 0)).toBe('没有可读取的文档，请检查扫描结果或文件权限。');
  });

  it('部分文件读取失败或超限时保留失败数量提示', () => {
    expect(computeInsightError([{ path: 'a' }], 2)).toBe('2 个文件读取失败或超过 2 MB，已跳过。');
  });

  it('成功读取且无失败时返回空串以清除旧错误', () => {
    expect(computeInsightError([{ path: 'a' }], 0)).toBe('');
  });
});
