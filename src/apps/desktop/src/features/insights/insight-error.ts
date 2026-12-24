/** 主题洞察统一错误态：缓存命中与重新计算共用，成功时返回空串以清除旧错误。 */
export function computeInsightError(docs: readonly unknown[], failed: number): string {
  if (docs.length === 0) {
    return '没有可读取的文档，请检查扫描结果或文件权限。';
  }
  if (failed > 0) {
    return `${failed} 个文件读取失败或超过 2 MB，已跳过。`;
  }
  return '';
}
