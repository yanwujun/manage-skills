import { describe, expect, it } from 'vitest';
import type { HubDiffReport } from '@manage-skills/core';
import { reportText } from '../src/features/hub-diff/service';

const report: HubDiffReport = {
  generatedAt: '2026-12-04T00:00:00.000Z',
  hubRoot: 'C:/hub',
  layout: 'skills',
  full: false,
  counts: { onlyInHub: 1, onlyInSpoke: 0, drift: 0, total: 1 },
  onlyInHub: [
    {
      skillName: 'demo',
      hub: { path: 'C:/hub/skills/demo/SKILL.md', hash: 'h1', mtimeMs: 1, size: 10 },
      spokes: [],
    },
  ],
  onlyInSpoke: [],
  drift: [],
};

describe('差异报告导出', () => {
  it('Markdown 包含统计表与条目', () => {
    const text = reportText(report, 'md');
    expect(text).toContain('# Hub 同步差异报告');
    expect(text).toContain('only-in-hub');
    expect(text).toContain('demo');
  });

  it('JSON 可被解析且字段稳定', () => {
    const parsed = JSON.parse(reportText(report, 'json')) as HubDiffReport;
    expect(parsed.counts.total).toBe(1);
    expect(parsed.onlyInHub[0]?.skillName).toBe('demo');
  });
});