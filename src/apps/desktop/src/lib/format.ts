/** 界面时间格式化：统一从 ISO 字符串或毫秒时间戳转成本地可读文本，不直接展示原始 ISO。 */

function toDate(value: string | number): Date | null {
  const date = typeof value === 'number' ? new Date(value) : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

const pad = (value: number): string => String(value).padStart(2, '0');

/** 列表与页头使用的短格式：`12-07 13:56`。 */
export function formatShortDateTime(value: string | number): string {
  const date = toDate(value);
  if (!date) return '—';
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(
    date.getMinutes(),
  )}`;
}

/** 悬浮提示使用的完整格式：`2026-12-07 13:56:12`。 */
export function formatFullDateTime(value: string | number): string {
  const date = toDate(value);
  if (!date) return '—';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}