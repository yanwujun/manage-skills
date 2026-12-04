import type { AgentId, ReadOnlyResource } from '@manage-skills/core';

/** 只读资源列表筛选：关键词匹配名称、完整路径与来源 Agent；agent 为空表示全部来源。 */
export function filterResources(
  items: ReadOnlyResource[],
  search: string,
  agent: AgentId | '',
): ReadOnlyResource[] {
  // 统一分隔符，Windows 路径用 `\` 也能被 `agents/reviewer` 这类关键词命中
  const keyword = search.trim().toLowerCase().replace(/\\/g, '/');
  return items.filter((item) => {
    if (agent && item.agent !== agent) return false;
    if (!keyword) return true;
    return [item.name, item.path, item.agent].some((field) =>
      field.toLowerCase().replace(/\\/g, '/').includes(keyword),
    );
  });
}