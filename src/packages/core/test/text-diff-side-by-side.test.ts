import { describe, expect, it } from 'vitest';
import { diffSideBySide } from '../src/index.js';

const texts = (rows: ReturnType<typeof diffSideBySide>) =>
  rows.map((row) => [row.kind, row.left?.text ?? '', row.right?.text ?? '']);

describe('双栏行对齐 diff', () => {
  it('完全相同全部为 same 且行号对齐', () => {
    const rows = diffSideBySide('a\nb\nc', 'a\nb\nc');
    expect(rows.every((row) => row.kind === 'same')).toBe(true);
    expect(rows[1]).toMatchObject({ left: { lineNo: 2, text: 'b' }, right: { lineNo: 2, text: 'b' } });
  });

  it('右侧插入行标记 added', () => {
    const rows = diffSideBySide('a\nc', 'a\nb\nc');
    expect(texts(rows)).toEqual([
      ['same', 'a', 'a'],
      ['added', '', 'b'],
      ['same', 'c', 'c'],
    ]);
  });

  it('左侧删除行标记 removed', () => {
    const rows = diffSideBySide('a\nb\nc', 'a\nc');
    expect(texts(rows)).toEqual([
      ['same', 'a', 'a'],
      ['removed', 'b', ''],
      ['same', 'c', 'c'],
    ]);
  });

  it('修改行配对为 changed', () => {
    const rows = diffSideBySide('a\nx\nc', 'a\ny\nc');
    expect(texts(rows)).toEqual([
      ['same', 'a', 'a'],
      ['changed', 'x', 'y'],
      ['same', 'c', 'c'],
    ]);
  });

  it('尾部新增行标记 added', () => {
    const rows = diffSideBySide('a', 'a\nb');
    expect(texts(rows)).toEqual([
      ['same', 'a', 'a'],
      ['added', '', 'b'],
    ]);
  });

  it('超过 2000 行退化为按行号比较', () => {
    const left = Array.from({ length: 2001 }, (_, index) => `line-${index}`);
    const right = [...left];
    right[0] = 'changed-0';
    const rows = diffSideBySide(left.join('\n'), right.join('\n'));
    expect(rows).toHaveLength(2001);
    expect(rows[0]?.kind).toBe('changed');
    expect(rows[1]?.kind).toBe('same');
  });

  it('CRLF 与 LF 视为相同换行', () => {
    const rows = diffSideBySide('a\r\nb', 'a\nb');
    expect(rows.every((row) => row.kind === 'same')).toBe(true);
  });
});