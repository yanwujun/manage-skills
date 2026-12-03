/** 跨 Agent 技能清单对照：纯函数，供桌面端与后续 CLI 复用。 */

import type { AgentId, SkillRecord } from '../types/index.js';

export interface CommonSkill {
  /** 技能名（frontmatter.name，缺失时用 relativePath） */
  name: string;
  left: SkillRecord[];
  right: SkillRecord[];
  /** 两侧全部记录的内容 hash 是否完全一致 */
  sameContent: boolean;
  /** 涉及的实例 id（去重） */
  instances: string[];
}

export interface RootCompareResult {
  leftAgent: AgentId;
  rightAgent: AgentId;
  onlyLeft: SkillRecord[];
  onlyRight: SkillRecord[];
  common: CommonSkill[];
}

export function compareSkillName(record: SkillRecord): string {
  return record.frontmatter.name ?? record.relativePath;
}

function hashSet(records: SkillRecord[]): string {
  return [...new Set(records.map((record) => record.hash))].sort().join('|');
}

function byName(records: SkillRecord[]): Map<string, SkillRecord[]> {
  const map = new Map<string, SkillRecord[]>();
  for (const record of records) {
    const name = compareSkillName(record);
    const list = map.get(name);
    if (list) list.push(record);
    else map.set(name, [record]);
  }
  return map;
}

function sortRecords(items: SkillRecord[]): SkillRecord[] {
  return [...items].sort(
    (a, b) => compareSkillName(a).localeCompare(compareSkillName(b)) || a.path.localeCompare(b.path),
  );
}

/**
 * 按 Agent 聚合本机技能并对照两侧清单。
 * - 忽略来源缓存（origin === 'source'）与 stale 记录；
 * - 同一 Agent 内同名多实例/多路径保留数组；
 * - sameContent 要求两侧全部记录 hash 集合一致。
 */
export function compareAgents(
  records: SkillRecord[],
  leftAgent: AgentId,
  rightAgent: AgentId,
): RootCompareResult {
  const eligible = records.filter((record) => record.origin !== 'source' && !record.stale);
  const left = byName(eligible.filter((record) => record.agent === leftAgent));
  const right = byName(eligible.filter((record) => record.agent === rightAgent));
  const names = new Set([...left.keys(), ...right.keys()]);

  const onlyLeft: SkillRecord[] = [];
  const onlyRight: SkillRecord[] = [];
  const common: CommonSkill[] = [];

  for (const name of names) {
    const leftRecords = left.get(name) ?? [];
    const rightRecords = right.get(name) ?? [];
    if (leftRecords.length > 0 && rightRecords.length === 0) {
      onlyLeft.push(...leftRecords);
    } else if (rightRecords.length > 0 && leftRecords.length === 0) {
      onlyRight.push(...rightRecords);
    } else if (leftRecords.length > 0 && rightRecords.length > 0) {
      common.push({
        name,
        left: leftRecords,
        right: rightRecords,
        sameContent: hashSet(leftRecords) === hashSet(rightRecords),
        instances: [
          ...new Set([...leftRecords, ...rightRecords].map((record) => record.instanceId)),
        ].sort(),
      });
    }
  }

  return {
    leftAgent,
    rightAgent,
    onlyLeft: sortRecords(onlyLeft),
    onlyRight: sortRecords(onlyRight),
    common: common.sort((a, b) => a.name.localeCompare(b.name)),
  };
}