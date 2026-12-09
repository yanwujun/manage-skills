/**
 * 主题词提取：从技能、指令与记忆正文中抽取高频词，供词云展示。
 * 纯函数，不依赖 DOM 与文件系统，便于单测。
 */

export type TermSource = 'skills' | 'commands' | 'memory';

export interface InsightDoc {
  source: TermSource;
  text: string;
}

export interface TermStat {
  term: string;
  /** 每个文档内同一词最多计的贡献（防止单个长文件主导） */
  count: number;
  /** 出现过该词的文档数 */
  docs: number;
  bySource: Record<TermSource, number>;
}

export interface AggregateOptions {
  /** 低于该出现次数的词直接丢弃，默认 2 */
  minCount?: number;
  /** 返回的最大词数，默认 80 */
  maxTerms?: number;
  /** 单个文档内同一词的最大计数，默认 5 */
  perDocCap?: number;
  stopwords?: ReadonlySet<string>;
}

/** 常见英文虚词与领域样板词，出现在几乎每个技能里，不构成主题。 */
const ENGLISH_STOPWORDS = [
  'about', 'after', 'again', 'against', 'all', 'also', 'always', 'and', 'another', 'any',
  'are', 'because', 'been', 'before', 'being', 'between', 'both', 'but', 'can', 'cannot',
  'could', 'default', 'does', 'each', 'ensure', 'even', 'every', 'example', 'examples',
  'file', 'files', 'first', 'following', 'for', 'from', 'further', 'get', 'give', 'guide', 'has',
  'have', 'here', 'how', 'however', 'include', 'includes', 'including', 'into', 'its', 'just',
  'keep', 'last', 'like', 'make', 'many', 'may', 'more', 'most', 'must', 'need', 'needs',
  'never', 'new', 'next', 'note', 'notes', 'only', 'other', 'our', 'out', 'over', 'path',
  'per', 'please', 'provide', 'provides', 'run', 'runs', 'same', 'see', 'set', 'should',
  'simple', 'simply', 'some', 'step', 'steps', 'still', 'such', 'support', 'supports', 'take',
  'than', 'that', 'the', 'their', 'them', 'then', 'there', 'these', 'they', 'this', 'those',
  'through', 'tool', 'tools', 'under', 'until', 'usage', 'use', 'used', 'user', 'users',
  'using', 'value', 'values', 'very', 'want', 'was', 'well', 'were', 'what', 'when', 'where',
  'which', 'while', 'will', 'with', 'within', 'without', 'work', 'working', 'would', 'your',
  'across', 'actually', 'add', 'added', 'adding', 'adds', 'allow', 'allowed', 'allows',
  'already', 'along', 'although', 'among', 'anyone', 'anything', 'around', 'available',
  'behind', 'below', 'call', 'called', 'calls', 'case', 'cases', 'certain', 'check',
  'checked', 'did', 'doing', 'done', 'either', 'enough', 'etc', 'everyone', 'everything',
  'except', 'happen', 'happens', 'inside', 'instead', 'know', 'known', 'look', 'looks',
  'needed', 'neither', 'nor', 'not', 'nothing', 'often', 'one', 'outside', 'own', 'part',
  'parts', 'place', 'quite', 'rather', 'read', 'really', 'require', 'required', 'requires',
  'several', 'show', 'shown', 'shows', 'something', 'someone', 'start', 'starts', 'stop',
  'stops', 'thing', 'things', 'though', 'thus', 'therefore', 'hence', 'toward', 'towards',
  'try', 'tries', 'turn', 'turns', 'unless', 'upon', 'usually', 'various', 'via', 'way',
  'ways', 'whether', 'write', 'writes', 'you',
  'agent', 'agents', 'skill', 'skills', 'claude', 'cursor', 'codex', 'hermes', 'markdown',
  'json', 'yaml', 'shell', 'bash', 'command', 'commands', 'script', 'scripts', 'doc', 'docs',
  'name', 'description', 'version', 'title', 'category', 'tags', 'frontmatter', 'metadata',
];

/** 常见中文虚词与样板词。 */
const CHINESE_STOPWORDS = [
  '一个', '一些', '这个', '那个', '我们', '你们', '他们', '可以', '需要', '使用', '进行',
  '通过', '支持', '提供', '包括', '相关', '内容', '文件', '技能', '指令', '记忆', '用户',
  '当前', '主要', '注意', '例如', '默认', '自动', '必须', '应该', '已经', '同时', '之后',
  '之前', '以下', '以上', '其中', '以及', '如果', '因为', '所以', '但是', '然后', '或者',
  '并且', '用于', '根据', '按照', '比如', '如下', '所有', '每个', '各种', '可能', '不会',
  '不能', '没有', '就是', '还是', '只是', '而且', '方面', '情况', '问题', '时候', '地方',
  '东西', '工作', '方式', '方法', '任务', '结果', '步骤', '操作', '功能', '示例', '场景',
  '不要', '是否', '直接', '全部', '明确', '累积', '选择', '执行', '确认', '版本', '范围',
  '类型', '说明', '描述', '名称', '标题', '正文', '关键', '常见', '有关', '对于', '关于',
  '由于', '因此', '从而', '而言', '来说', '上面', '下面', '这里', '那里', '现在', '目前',
  '一起', '一样', '一般', '一定', '部分', '之间', '内部', '外部', '整个', '统一', '具体',
  '详细', '正确', '前面', '后面', '最后', '首先', '其次', '再次',
];

/** 无分词器时回退到 2-gram：含这些虚词字的片段多半是跨词边界碎片。 */
const CJK_STOP_CHARS = new Set(
  '的了是在和与或把被这那其之而且但个么呢吧啊吗着过又很更最太只及就都也还我你他她它们'.split(''),
);

export const DEFAULT_STOPWORDS: ReadonlySet<string> = new Set([
  ...ENGLISH_STOPWORDS,
  ...CHINESE_STOPWORDS,
]);

/** 规范化用户忽略列表：仅保留长度 ≥2 的字符串，去重并排序。 */
export function normalizeStopwords(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  for (const item of input) {
    if (typeof item !== 'string') continue;
    const word = item.trim().toLowerCase();
    if (word.length < 2 || seen.has(word)) continue;
    seen.add(word);
  }
  return [...seen].sort((a, b) => a.localeCompare(b));
}

const CODE_BLOCK = /```[\s\S]*?```/g;
const INLINE_CODE = /`[^`]*`/g;
const URL_PATTERN = /https?:\/\/\S+/g;
const TOKEN_PATTERN = /[A-Za-z][A-Za-z0-9_-]{2,}|[㐀-鿿]+/g;

type WordSegmenter = { segment: (input: string) => Iterable<{ segment: string; isWordLike?: boolean }> };

function createSegmenter(): WordSegmenter | null {
  const SegmenterCtor = (Intl as unknown as { Segmenter?: new (locale: string, options: { granularity: string }) => WordSegmenter })
    .Segmenter;
  if (!SegmenterCtor) return null;
  try {
    return new SegmenterCtor('zh-Hans', { granularity: 'word' });
  } catch {
    return null;
  }
}

/** 优先用 ICU 分词（WebView2 与完整 ICU 的 Node 均提供）；不可用时回退 2-gram。 */
const CHINESE_SEGMENTER = createSegmenter();
/** 部分运行时（如 small-icu）虽有 Segmenter，但把整段中文当一个词，需按不可用处理。 */
const SEGMENTER_USABLE = CHINESE_SEGMENTER
  ? countWordSegments('合同评审流程') >= 3
  : false;

function countWordSegments(run: string): number {
  if (!CHINESE_SEGMENTER) return 0;
  let count = 0;
  for (const part of CHINESE_SEGMENTER.segment(run)) {
    if (part.isWordLike !== false) count += 1;
  }
  return count;
}

function segmentChinese(run: string): string[] {
  if (CHINESE_SEGMENTER && SEGMENTER_USABLE) {
    const words: string[] = [];
    for (const part of CHINESE_SEGMENTER.segment(run)) {
      if (part.isWordLike !== false) words.push(part.segment);
    }
    return words;
  }
  const grams: string[] = [];
  for (let i = 0; i + 1 < run.length; i += 1) {
    const gram = run.slice(i, i + 2);
    if (!hasStopChar(gram)) grams.push(gram);
  }
  return grams;
}

function hasStopChar(term: string): boolean {
  for (const char of term) {
    if (CJK_STOP_CHARS.has(char)) return true;
  }
  return false;
}

/** 去掉代码块、行内代码与 URL——示例代码不是主题内容。 */
export function stripNonProse(text: string): string {
  return text.replace(CODE_BLOCK, ' ').replace(INLINE_CODE, ' ').replace(URL_PATTERN, ' ');
}

/** 分词：英文按整词（≥3 字符）小写；中文优先 ICU 分词，回退 2-gram。 */
export function tokenize(text: string): string[] {
  const tokens: string[] = [];
  const matches = stripNonProse(text).match(TOKEN_PATTERN) ?? [];
  for (const raw of matches) {
    if (/^[A-Za-z]/.test(raw)) {
      tokens.push(raw.toLowerCase().replace(/[-_]+$/, ''));
      continue;
    }
    for (const word of segmentChinese(raw)) {
      if (word.length >= 2) tokens.push(word);
    }
  }
  return tokens;
}

/** 汇总多份文档的词频：同一文档内同一词最多计 perDocCap 次。 */
export function aggregateTerms(docs: InsightDoc[], options: AggregateOptions = {}): TermStat[] {
  const minCount = options.minCount ?? 2;
  const maxTerms = options.maxTerms ?? 80;
  const perDocCap = options.perDocCap ?? 5;
  const stopwords = options.stopwords ?? DEFAULT_STOPWORDS;

  const map = new Map<string, TermStat>();
  for (const doc of docs) {
    const seen = new Set<string>();
    const counts = new Map<string, number>();
    for (const term of tokenize(doc.text)) {
      if (stopwords.has(term) || term.length < 2) continue;
      const next = (counts.get(term) ?? 0) + 1;
      counts.set(term, next);
      let stat = map.get(term);
      if (!stat) {
        stat = {
          term,
          count: 0,
          docs: 0,
          bySource: { skills: 0, commands: 0, memory: 0 },
        };
        map.set(term, stat);
      }
      if (next <= perDocCap) {
        stat.count += 1;
        stat.bySource[doc.source] += 1;
      }
      if (!seen.has(term)) {
        seen.add(term);
        stat.docs += 1;
      }
    }
  }

  return [...map.values()]
    .filter((stat) => stat.count >= minCount)
    .sort((a, b) => b.count - a.count || a.term.localeCompare(b.term))
    .slice(0, maxTerms);
}