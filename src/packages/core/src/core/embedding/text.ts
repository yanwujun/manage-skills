import { parseSkillFile } from '../frontmatter.js';
import type { SkillRecord } from '../../types/index.js';

export const DEFAULT_EMBEDDING_MAX_TOKENS = 512;

const CJK = /[㐀-鿿豈-﫿]/;

/** 粗略 token 估算：中文按字计 1，其它按 4 字符计 1。 */
function tokenCost(segment: string): number {
  if (CJK.test(segment)) return 1;
  return Math.max(1, Math.ceil(segment.length / 4));
}

/** 按 token 预算截断，尽量保留完整词/字边界。 */
export function truncateToTokenBudget(
  text: string,
  maxTokens: number = DEFAULT_EMBEDDING_MAX_TOKENS,
): string {
  if (maxTokens <= 0) return '';
  const segments = text.match(/[㐀-鿿豈-﫿]|[^\s㐀-鿿豈-﫿]+|\s+/g) ?? [];
  let used = 0;
  let result = '';
  for (const segment of segments) {
    const cost = /^\s+$/.test(segment) ? 0 : tokenCost(segment);
    if (used + cost > maxTokens) break;
    used += cost;
    result += segment;
  }
  return result.trim();
}

export interface EmbeddingTextOptions {
  sendBody?: boolean;
  maxTokens?: number;
}

/** 生成用于嵌入的文本：默认名称 + 描述；sendBody=true 时追加正文。 */
export function buildEmbeddingText(
  record: SkillRecord,
  body: string,
  options: EmbeddingTextOptions = {},
): string {
  const name = record.frontmatter.name ?? record.relativePath;
  const description = record.frontmatter.description ?? '';
  const parts = [name, description];
  if (options.sendBody) parts.push(body);
  const text = parts
    .map((part) => part.trim())
    .filter(Boolean)
    .join('\n\n');
  return truncateToTokenBudget(text, options.maxTokens ?? DEFAULT_EMBEDDING_MAX_TOKENS);
}

/** 从 SKILL.md 全文生成嵌入文本。 */
export function buildEmbeddingTextFromContent(
  record: SkillRecord,
  content: string,
  options: EmbeddingTextOptions = {},
): string {
  return buildEmbeddingText(record, parseSkillFile(content).body, options);
}

/** 余弦相似度；零向量返回 0。 */
export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  const length = Math.min(a.length, b.length);
  if (length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < length; i += 1) {
    const x = a[i]!;
    const y = b[i]!;
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}