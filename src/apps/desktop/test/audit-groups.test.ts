import { describe, expect, it } from 'vitest';
import type { AuditReport, Finding } from '@manage-skills/core';
import { buildAuditGroups } from '../src/features/audit/audit-groups';

function finding(kind: Finding['kind'], paths: string[]): Finding {
  return {
    id: `${kind}-${paths.join('-')}`,
    kind,
    severity: 'warning',
    title: kind,
    message: '',
    suggestion: '',
    evidence: {},
    sides: paths.map((path, index) => ({
      skillName: `skill-${index}`,
      agent: 'claude-code',
      instanceId: 'i',
      root: 'root',
      path,
      relativePath: `skill-${index}/SKILL.md`,
      hash: `h${index}`,
      mtimeMs: 1,
      size: 1,
    })),
  };
}

describe('审计分组', () => {
  it('固定输出五类，按路径去重并保留空分组', () => {
    const report: AuditReport = {
      generatedAt: '2026-12-04T00:00:00.000Z',
      total: 2,
      full: false,
      syncHint: '',
      counts: {
        drift: 0,
        dup: 1,
        invalid: 1,
        'name-path-conflict': 0,
        similar: 0,
        'version-drift': 0,
      },
      findings: [finding('dup', ['/a', '/b']), finding('invalid', ['/a'])],
    };

    const groups = buildAuditGroups(report);

    expect(groups.map((group) => group.kind)).toEqual([
      'drift',
      'dup',
      'invalid',
      'name-path-conflict',
      'version-drift',
    ]);
    expect(groups.find((group) => group.kind === 'dup')?.paths).toEqual(['/a', '/b']);
    expect(groups.find((group) => group.kind === 'invalid')?.paths).toEqual(['/a']);
    expect(groups.find((group) => group.kind === 'drift')?.findings).toEqual([]);
  });
});