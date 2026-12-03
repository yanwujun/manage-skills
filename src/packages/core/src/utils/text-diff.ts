export type SideBySideKind = 'same' | 'added' | 'removed' | 'changed';

export interface SideBySideCell {
  /** 1 起始行号 */
  lineNo: number;
  text: string;
}

export interface SideBySideRow {
  left?: SideBySideCell;
  right?: SideBySideCell;
  kind: SideBySideKind;
}

/** 超过该行数时退化为按行号比较，避免 O(n²) 内存。 */
const SIDE_BY_SIDE_LIMIT = 2000;

function positionalRows(left: string[], right: string[]): SideBySideRow[] {
  const rows: SideBySideRow[] = [];
  const max = Math.max(left.length, right.length);
  for (let index = 0; index < max; index += 1) {
    const a = left[index];
    const b = right[index];
    const lineNo = index + 1;
    if (a !== undefined && b !== undefined) {
      rows.push({
        left: { lineNo, text: a },
        right: { lineNo, text: b },
        kind: a === b ? 'same' : 'changed',
      });
    } else if (a !== undefined) {
      rows.push({ left: { lineNo, text: a }, kind: 'removed' });
    } else {
      rows.push({ right: { lineNo, text: b! }, kind: 'added' });
    }
  }
  return rows;
}

/**
 * 左右逐行对齐的差异结果：用 LCS 找出相同行作为锚点，
 * 未匹配区间内左右都有内容时配对为 changed，仅一侧为 added/removed。
 */
export function diffSideBySide(before: string, after: string): SideBySideRow[] {
  const left = splitLines(before);
  const right = splitLines(after);

  if (left.length > SIDE_BY_SIDE_LIMIT || right.length > SIDE_BY_SIDE_LIMIT) {
    return positionalRows(left, right);
  }

  const n = left.length;
  const m = right.length;
  const dp: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    const row = dp[i]!;
    const next = dp[i + 1]!;
    for (let j = m - 1; j >= 0; j -= 1) {
      row[j] =
        left[i] === right[j]
          ? (next[j + 1] ?? 0) + 1
          : Math.max(next[j] ?? 0, row[j + 1] ?? 0);
    }
  }

  const matches: Array<[number, number]> = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (left[i] === right[j]) {
      matches.push([i, j]);
      i += 1;
      j += 1;
    } else if ((dp[i + 1]?.[j] ?? 0) >= (dp[i]?.[j + 1] ?? 0)) {
      i += 1;
    } else {
      j += 1;
    }
  }

  const rows: SideBySideRow[] = [];
  let prevLeft = 0;
  let prevRight = 0;

  const pushGap = (leftEnd: number, rightEnd: number): void => {
    const gapLeft = leftEnd - prevLeft;
    const gapRight = rightEnd - prevRight;
    const size = Math.max(gapLeft, gapRight);
    for (let offset = 0; offset < size; offset += 1) {
      const aIndex = prevLeft + offset;
      const bIndex = prevRight + offset;
      const a = aIndex < leftEnd ? left[aIndex] : undefined;
      const b = bIndex < rightEnd ? right[bIndex] : undefined;
      if (a !== undefined && b !== undefined) {
        rows.push({
          left: { lineNo: aIndex + 1, text: a },
          right: { lineNo: bIndex + 1, text: b },
          kind: 'changed',
        });
      } else if (a !== undefined) {
        rows.push({ left: { lineNo: aIndex + 1, text: a }, kind: 'removed' });
      } else if (b !== undefined) {
        rows.push({ right: { lineNo: bIndex + 1, text: b }, kind: 'added' });
      }
    }
  };

  for (const [matchLeft, matchRight] of matches) {
    pushGap(matchLeft, matchRight);
    rows.push({
      left: { lineNo: matchLeft + 1, text: left[matchLeft]! },
      right: { lineNo: matchRight + 1, text: right[matchRight]! },
      kind: 'same',
    });
    prevLeft = matchLeft + 1;
    prevRight = matchRight + 1;
  }
  pushGap(n, m);

  return rows;
}

export interface TextDiffStats {
  added: number;
  removed: number;
  changed: number;
}

export interface TextDiffResult {
  stats: TextDiffStats;
  /** 仅当 includeLines 为 true 时包含差异行（默认脱敏时不生成） */
  lines: string[];
}

function splitLines(text: string): string[] {
  return text.replace(/\r\n/g, '\n').split('\n');
}

/**
 * 按行位置比较两份文本，产出增/删/改统计；
 * 仅在显式要求时输出差异行（前 maxLines 条），默认不携带正文。
 */
export function diffText(
  before: string,
  after: string,
  options: { includeLines?: boolean; maxLines?: number } = {},
): TextDiffResult {
  const left = splitLines(before);
  const right = splitLines(after);
  let added = 0;
  let removed = 0;
  let changed = 0;
  const lines: string[] = [];
  const max = Math.max(left.length, right.length);

  for (let i = 0; i < max; i += 1) {
    const a = left[i];
    const b = right[i];
    if (a === b) continue;

    if (a === undefined) {
      added += 1;
      if (options.includeLines && lines.length < (options.maxLines ?? 40)) lines.push(`+ ${b}`);
    } else if (b === undefined) {
      removed += 1;
      if (options.includeLines && lines.length < (options.maxLines ?? 40)) lines.push(`- ${a}`);
    } else {
      changed += 1;
      if (options.includeLines && lines.length < (options.maxLines ?? 40)) {
        lines.push(`- ${a}`, `+ ${b}`);
      }
    }
  }

  return { stats: { added, removed, changed }, lines };
}