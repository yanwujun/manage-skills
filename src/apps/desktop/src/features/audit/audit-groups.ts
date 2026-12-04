import type { AuditReport, Finding, FindingKind } from '@manage-skills/core';

export interface AuditKindMeta {
  kind: FindingKind;
  label: string;
  description: string;
}

/** 桌面端审计页固定展示的五类检测，与 CLI audit 一致（相似组不在本页计算）。 */
export const AUDIT_KIND_META: AuditKindMeta[] = [
  { kind: 'drift', label: '跨根差异', description: '同名技能内容 hash 不同；跨 Agent 重复属正常情况' },
  { kind: 'dup', label: '不同名同内容', description: '内容完全相同、名称不同，可保留一份权威版本' },
  { kind: 'invalid', label: '无效技能', description: 'frontmatter 缺失或 YAML 损坏，可能无法加载' },
  { kind: 'name-path-conflict', label: '同名同路径冲突', description: '同一 Agent 下重名重路径，可能有一份被静默覆盖' },
  { kind: 'version-drift', label: '版本未升号', description: '内容已变化但 frontmatter version 未升' },
];

export interface AuditGroup extends AuditKindMeta {
  findings: Finding[];
  paths: string[];
}

export function buildAuditGroups(report: AuditReport): AuditGroup[] {
  return AUDIT_KIND_META.map((meta) => {
    const findings = report.findings.filter((finding) => finding.kind === meta.kind);
    const paths = [...new Set(findings.flatMap((finding) => finding.sides.map((side) => side.path)))];
    return { ...meta, findings, paths };
  });
}