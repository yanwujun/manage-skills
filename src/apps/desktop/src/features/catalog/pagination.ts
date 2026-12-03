/** 技能列表分页：纯函数，便于单测与 UI 复用。 */

export const PAGE_SIZE_OPTIONS = [20, 50, 100] as const;
export const DEFAULT_PAGE_SIZE = 20;

/** 总页数；空列表也返回 1，避免出现「第 1 / 0 页」。 */
export function pageCount(total: number, pageSize: number): number {
  if (pageSize <= 0) return 1;
  return Math.max(1, Math.ceil(total / pageSize));
}

/** 把页码钳制到 [1, 总页数]。 */
export function clampPage(page: number, total: number, pageSize: number): number {
  const max = pageCount(total, pageSize);
  return Math.min(Math.max(1, Math.floor(page) || 1), max);
}

/** 取当前页数据；页码越界时按最后一页返回。 */
export function paginateSkills<T>(items: T[], page: number, pageSize: number): T[] {
  const current = clampPage(page, items.length, pageSize);
  const start = (current - 1) * pageSize;
  return items.slice(start, start + pageSize);
}