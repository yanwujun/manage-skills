/** 只读资源展示用的格式化函数。 */

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function formatTime(mtimeMs: number): string {
  if (!mtimeMs) return '—';
  return new Date(mtimeMs).toLocaleString('zh-CN', { hour12: false });
}