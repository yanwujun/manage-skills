import { describe, expect, it } from 'vitest';
import type { AuditReport, Finding, SkillErrorKind } from '@manage-skills/core';
import { buildAuditGroups } from '../src/features/audit/audit-groups';

function finding(
  kind: Finding['kind'],
  paths: string[],
  errorKind?: SkillErrorKind,
): Finding {
  return {
    id: `${kind}-${paths.join('-')}`,
    kind,
    severity: 'warning',
    title: kind,
    message: '',
    suggestion: '',
    evidence: errorKind ? { errorKind } : {},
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
  it('固定输出六类，按路径去重并保留空分组', () => {
    const report: AuditReport = {
      generatedAt: '2026-12-09T00:00:00.000Z',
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
        unversioned: 0,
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
      'unversioned',
    ]);
    expect(groups.find((group) => group.kind === 'dup')?.paths).toEqual(['/a', '/b']);
    expect(groups.find((group) => group.kind === 'invalid')?.paths).toEqual(['/a']);
    expect(groups.find((group) => group.kind === 'drift')?.findings).toEqual([]);
  });

  it('区分信息级与告警级', () => {
    const report: AuditReport = {
      generatedAt: '2026-12-09T00:00:00.000Z',
      total: 0,
      full: false,
      syncHint: '',
      counts: {
        drift: 0,
        dup: 0,
        invalid: 0,
        'name-path-conflict': 0,
        similar: 0,
        'version-drift': 0,
        unversioned: 0,
      },
      findings: [],
    };

    const severity = Object.fromEntries(
      buildAuditGroups(report).map((group) => [group.kind, group.severity]),
    );

    expect(severity.drift).toBe('info');
    expect(severity.unversioned).toBe('info');
    expect(severity.invalid).toBe('error');
    expect(severity['version-drift']).toBe('warning');
  });

  it('汇总 invalid 的损坏原因', () => {
    const report: AuditReport = {
      generatedAt: '2026-12-09T00:00:00.000Z',
      total: 2,
      full: false,
      syncHint: '',
      counts: {
        drift: 0,
        dup: 0,
        invalid: 2,
        'name-path-conflict': 0,
        similar: 0,
        'version-drift': 0,
        unversioned: 0,
      },
      findings: [
        finding('invalid', ['/a'], 'nul'),
        finding('invalid', ['/b'], 'frontmatter-missing'),
      ],
    };

    const group = buildAuditGroups(report).find((item) => item.kind === 'invalid');
    expect(group?.reasonSummary).toBe('NUL 损坏 ×1；缺少 frontmatter ×1');
  });
});