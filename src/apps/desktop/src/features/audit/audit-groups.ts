import type {
  AuditReport,
  Finding,
  FindingKind,
  SkillErrorKind,
} from '@manage-skills/core';

export interface AuditKindMeta {
  kind: FindingKind;
  label: string;
  description: string;
  /** 展示配色：info 用中性色，warning/error 用告警色 */
  severity: 'error' | 'warning' | 'info';
}

/** 桌面端审计页固定展示的六类检测，与 CLI audit 一致（相似组不在本页计算）。 */
export const AUDIT_KIND_META: AuditKindMeta[] = [
  {
    kind: 'drift',
    label: '跨根差异',
    description: '同名技能内容 hash 不同；跨 Agent 重复属正常情况',
    severity: 'info',
  },
  {
    kind: 'dup',
    label: '不同名同内容',
    description: '内容完全相同、名称不同，可保留一份权威版本',
    severity: 'info',
  },
  {
    kind: 'invalid',
    label: '无效技能',
    description: 'frontmatter 缺失、文件损坏或 YAML 错误，可能无法加载',
    severity: 'error',
  },
  {
    kind: 'name-path-conflict',
    label: '同名同路径冲突',
    description: '同一 Agent 下重名重路径，可能有一份被静默覆盖',
    severity: 'error',
  },
  {
    kind: 'version-drift',
    label: '版本未升号',
    description: '内容已变化但 frontmatter version 未升',
    severity: 'warning',
  },
  {
    kind: 'unversioned',
    label: '未声明版本',
    description: '内容已变化但从未声明 version，仅供了解',
    severity: 'info',
  },
];

const ERROR_KIND_LABELS: Record<SkillErrorKind, string> = {
  nul: 'NUL 损坏',
  empty: '空文件',
  encoding: '编码损坏',
  yaml: 'YAML 损坏',
  'frontmatter-missing': '缺少 frontmatter',
  'read-failed': '读取失败',
  'symlink-broken': '链接失效',
};

function summarizeReasons(findings: Finding[]): string | undefined {
  if (findings.length === 0) return undefined;
  const counts = new Map<string, number>();
  for (const finding of findings) {
    const kind = finding.evidence.errorKind;
    const label = kind ? ERROR_KIND_LABELS[kind] : '解析失败';
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts.entries()].map(([label, count]) => `${label} ×${count}`).join('；');
}

export interface AuditGroup extends AuditKindMeta {
  findings: Finding[];
  paths: string[];
  /** invalid 类的损坏原因汇总（如「NUL 损坏 ×1；缺少 frontmatter ×1」） */
  reasonSummary?: string;
}

export function buildAuditGroups(report: AuditReport): AuditGroup[] {
  return AUDIT_KIND_META.map((meta) => {
    const findings = report.findings.filter((finding) => finding.kind === meta.kind);
    const paths = [...new Set(findings.flatMap((finding) => finding.sides.map((side) => side.path)))];
    const reasonSummary = meta.kind === 'invalid' ? summarizeReasons(findings) : undefined;
    return { ...meta, findings, paths, ...(reasonSummary ? { reasonSummary } : {}) };
  });
}