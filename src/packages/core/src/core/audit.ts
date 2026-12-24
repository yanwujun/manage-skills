import { diffText } from '../utils/text-diff.js';
import { toFindingSide } from '../report/types.js';
import type {
  AuditOptions,
  AuditReport,
  Finding,
  FindingKind,
} from '../report/types.js';
import type { SimilarityGroup } from './similarity.js';
import type { HistoryEntry, SkillErrorKind, SkillRecord } from '../types/index.js';
import { findVersionDrifts } from './history.js';
import { isActiveRecord } from './records.js';
import {
  filterSuppressedFindings,
  type AuditSuppressionEntry,
} from '../storage/audit-suppressions.js';

const HERMES_DESCRIPTION_LIMIT = 60;

/** 构建审计报告时的 IO 能力（读取技能正文用于 diff 统计），由调用方注入。 */
export interface AuditBuildOptions extends AuditOptions {
  readText?: (path: string) => Promise<string>;
  /** 已计算好的高置信相似组（由调用方用 computeSimilarity 生成） */
  similarityGroups?: SimilarityGroup[];
  /** 版本历史（用于 version-drift 判定） */
  history?: HistoryEntry[];
  /** 已忽略的审计项（key 匹配后从报告与计数中剔除） */
  suppressions?: AuditSuppressionEntry[];
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const groupKey = key(item);
    const list = map.get(groupKey);
    if (list) {
      list.push(item);
    } else {
      map.set(groupKey, [item]);
    }
  }
  return map;
}

function skillName(record: SkillRecord): string {
  return record.frontmatter.name ?? record.relativePath;
}

function emptyCounts(): Record<FindingKind, number> {
  return {
    drift: 0,
    dup: 0,
    invalid: 0,
    'name-path-conflict': 0,
    similar: 0,
    'version-drift': 0,
    unversioned: 0,
  };
}

function detectVersionDrift(
  records: SkillRecord[],
  history: HistoryEntry[] | undefined,
): Finding[] {
  if (!history || history.length === 0) return [];

  const byPath = new Map(records.map((record) => [record.path, record]));
  const findings: Finding[] = [];

  for (const drift of findVersionDrifts(history)) {
    const record = byPath.get(drift.path);
    if (!record) continue;

    if (!drift.everVersioned) {
      findings.push({
        id: `unversioned:${drift.path}`,
        kind: 'unversioned',
        severity: 'info',
        title: `未声明版本：${skillName(record)}`,
        message: '内容已变化，frontmatter 从未声明 version',
        sides: [toFindingSide(record)],
        evidence: {
          hash: drift.latest.hash,
          previousHash: drift.baseline.hash,
        },
        suggestion: '如需版本纪律，请在 frontmatter 补 version 基线（如 0.1.0）后重新扫描',
      });
      continue;
    }

    const version = drift.latest.version;
    findings.push({
      id: `version-drift:${drift.path}`,
      kind: 'version-drift',
      severity: 'warning',
      title: `内容已变但版本未升：${skillName(record)}`,
      message: version
        ? `内容已变化，version 仍为 ${version}`
        : '内容已变化，frontmatter 缺少 version 字段',
      sides: [toFindingSide(record)],
      evidence: {
        hash: drift.latest.hash,
        previousHash: drift.baseline.hash,
        ...(version ? { version } : {}),
        ...(drift.baseline.version ? { previousVersion: drift.baseline.version } : {}),
      },
      suggestion: `确认改动合理后执行 manage-skills version bump ${skillName(record)} --note "<变更原因>"`,
    });
  }

  return findings;
}

async function detectDrift(records: SkillRecord[], options: AuditBuildOptions): Promise<Finding[]> {
  const findings: Finding[] = [];
  const groups = groupBy(records, skillName);

  for (const [name, group] of groups) {
    const byHash = groupBy(group, (record) => record.hash);
    if (byHash.size < 2) continue;

    const sides = [...byHash.values()].map((list) => toFindingSide(list[0]!));
    let diffStats: Finding['evidence']['diffStats'];
    let diffLines: string[] | undefined;

    if (options.readText && sides.length >= 2) {
      try {
        const [left, right] = await Promise.all([
          options.readText(sides[0]!.path),
          options.readText(sides[1]!.path),
        ]);
        const diff = diffText(left, right, {
          includeLines: options.full,
          maxLines: options.maxDiffLines,
        });
        diffStats = diff.stats;
        if (options.full) diffLines = diff.lines;
      } catch {
        // 读取失败时仅给出 hash 信息，不中断审计
      }
    }

    findings.push({
      id: `drift:${name}`,
      kind: 'drift',
      severity: 'info',
      title: `跨根差异：${name}`,
      message: `${byHash.size} 个不同版本，涉及 ${group.length} 个实例；跨根重复属正常情况`,
      sides,
      evidence: { hash: sides[0]?.hash, ...(diffStats ? { diffStats } : {}) },
      suggestion: '如需对比内容差异请使用跨根对比；同 Agent 内重名才会进入冲突处理',
      ...(diffLines ? { diffLines } : {}),
    });
  }

  return findings;
}

function detectDup(records: SkillRecord[]): Finding[] {
  const findings: Finding[] = [];
  const groups = groupBy(
    records.filter((record) => record.hash !== ''),
    (record) => record.hash,
  );

  for (const [hash, group] of groups) {
    const names = new Set(group.map(skillName));
    if (names.size < 2) continue;
    findings.push({
      id: `dup:${hash.slice(0, 12)}`,
      kind: 'dup',
      severity: 'info',
      title: `内容相同但名称不同：${[...names].join(' / ')}`,
      message: `${group.length} 份技能内容完全一致`,
      sides: group.map(toFindingSide),
      evidence: { hash },
      suggestion: '保留一份作为权威版本，其余可标记为重复',
    });
  }

  return findings;
}

const INVALID_SUGGESTIONS: Record<SkillErrorKind, string> = {
  nul: '文件内容为 NUL 填充，编辑无法修复；请从备份或其它副本恢复，或确认后删除该技能目录',
  empty: '文件内容为空；请补全 frontmatter 与正文，或确认后删除',
  encoding: '文件不是有效 UTF-8；请转码为 UTF-8 后重新扫描',
  yaml: '修复 frontmatter 的 YAML 语法后重新扫描',
  'frontmatter-missing': '在文件开头补上 --- 包裹的 frontmatter',
  'read-failed': '检查文件权限或占用后重新扫描',
  'symlink-broken': '修复或移除失效的符号链接',
};

function invalidSuggestion(errorKind: SkillErrorKind | undefined): string {
  return errorKind ? INVALID_SUGGESTIONS[errorKind] : '补齐或修复 frontmatter 后重新扫描';
}

function detectInvalid(records: SkillRecord[]): Finding[] {
  const findings: Finding[] = [];

  for (const record of records) {
    if (record.status === 'invalid') {
      findings.push({
        id: `invalid:${record.path}`,
        kind: 'invalid',
        severity: 'error',
        title: `技能无法解析：${skillName(record)}`,
        message: record.error ?? 'frontmatter 解析失败',
        sides: [toFindingSide(record)],
        evidence: {
          agent: record.agent,
          instanceId: record.instanceId,
          ...(record.errorKind ? { errorKind: record.errorKind } : {}),
          ...(record.error ? { reason: record.error } : {}),
        },
        suggestion: invalidSuggestion(record.errorKind),
      });
    }

    if (record.agent === 'hermes') {
      const description = record.frontmatter.description ?? '';
      if (description.length > HERMES_DESCRIPTION_LIMIT) {
        findings.push({
          id: `invalid:hermes-description:${record.path}`,
          kind: 'invalid',
          severity: 'warning',
          title: `Hermes description 超长：${skillName(record)}`,
          message: `${description.length} 字符，超过 ${HERMES_DESCRIPTION_LIMIT} 字符上限`,
          sides: [toFindingSide(record)],
          evidence: {
            agent: 'hermes',
            instanceId: record.instanceId,
            reason: `description ${description.length} 字符`,
          },
          suggestion: '把详细说明移到正文，把 description 控制在 60 字符以内',
        });
      }
    }
  }

  return findings;
}

function detectNamePathConflict(records: SkillRecord[]): Finding[] {
  const findings: Finding[] = [];
  const groups = groupBy(records, (record) => `${record.agent}|${record.relativePath}`);

  for (const [key, group] of groups) {
    if (group.length < 2) continue;
    const names = new Set(group.map(skillName));
    if (names.size > 1) continue;

    const [agent, ...rest] = key.split('|');
    findings.push({
      id: `conflict:${key}`,
      kind: 'name-path-conflict',
      severity: 'error',
      title: `同 agent 内重名重路径：${[...names][0]}`,
      message: `${group.length} 份同名技能位于同一相对路径，可能有一份无法加载`,
      sides: group.map(toFindingSide),
      evidence: { agent: agent as SkillRecord['agent'], relativePath: rest.join('|') },
      suggestion: '重命名其中一份，或确认哪一份应当被加载',
    });
  }

  return findings;
}

function detectSimilar(records: SkillRecord[], groups: SimilarityGroup[] | undefined): Finding[] {
  if (!groups || groups.length === 0) return [];
  const byPath = new Map(records.map((record) => [record.path, record]));
  const findings: Finding[] = [];

  for (const group of groups) {
    const sides = group.members
      .map((path) => byPath.get(path))
      .filter((record): record is SkillRecord => Boolean(record))
      .map(toFindingSide);
    if (sides.length < 2) continue;

    const names = sides.map((side) => side.skillName).join(' / ');
    findings.push({
      id: `similar:${group.id}`,
      kind: 'similar',
      severity: group.score >= 0.8 ? 'warning' : 'info',
      title: `近似重复：${names}`,
      message:
        `${sides.length} 份技能内容高度相似（最高 ${(group.score * 100).toFixed(0)}%）` +
        (group.chained ? '，组内并非全部两两相似' : ''),
      sides,
      evidence: { similarity: { score: group.score, chained: group.chained } },
      suggestion: '对比后保留一份；确认不是重复可标记为忽略',
    });
  }

  return findings;
}

export async function buildAuditReport(
  records: SkillRecord[],
  options: AuditBuildOptions = {},
): Promise<AuditReport> {
  const auditable = records.filter((record) => !record.generated && isActiveRecord(record));
  const findings = filterSuppressedFindings(
    [
      ...(await detectDrift(auditable, options)),
      ...detectDup(auditable),
      ...detectInvalid(auditable),
      ...detectNamePathConflict(auditable),
      ...detectSimilar(auditable, options.similarityGroups),
      ...detectVersionDrift(auditable, options.history),
    ],
    options.suppressions ?? [],
  );

  const counts = emptyCounts();
  for (const finding of findings) {
    counts[finding.kind] += 1;
  }

  const syncable = counts.dup;
  return {
    generatedAt: (options.now ?? new Date()).toISOString(),
    total: findings.length,
    counts,
    findings,
    syncHint:
      syncable > 0
        ? `检测到 ${syncable} 处可同步项，后续版本将支持从报告直接生成同步计划`
        : '未检测到可同步项',
    full: options.full ?? false,
  };
}