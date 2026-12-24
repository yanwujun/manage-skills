import { syncRecordExclusionReason, type AgentId, type SkillRecord } from '@manage-skills/core';

export interface ConflictGroup {
  /** Agent + 技能名组成的稳定键 */
  key: string;
  agent: AgentId;
  name: string;
  sides: SkillRecord[];
}

/**
 * 按 Agent + 技能名聚合，内容 hash 不同的组视为同名加载冲突。
 * 跨 Agent 同名属正常重复，不进入冲突；只读来源、未审与 stale 条目不参与。
 */
export function buildConflicts(skills: SkillRecord[]): ConflictGroup[] {
  const groups = new Map<string, { agent: AgentId; name: string; sides: SkillRecord[] }>();

  for (const record of skills) {
    if (syncRecordExclusionReason(record)) continue;
    const name = record.frontmatter.name ?? record.relativePath;
    const key = `${record.agent}|${name}`;
    const group = groups.get(key);
    if (group) group.sides.push(record);
    else groups.set(key, { agent: record.agent, name, sides: [record] });
  }

  const result: ConflictGroup[] = [];
  for (const [key, group] of groups) {
    if (new Set(group.sides.map((record) => record.hash)).size < 2) continue;
    result.push({
      key,
      agent: group.agent,
      name: group.name,
      sides: [...group.sides].sort((a, b) => a.path.localeCompare(b.path)),
    });
  }

  return result.sort(
    (a, b) => a.agent.localeCompare(b.agent) || a.name.localeCompare(b.name),
  );
}