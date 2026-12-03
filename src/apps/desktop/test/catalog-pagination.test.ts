import { describe, expect, it } from 'vitest';
import {
  clampPage,
  pageCount,
  paginateSkills,
  PAGE_SIZE_OPTIONS,
} from '../src/features/catalog/pagination';

const items = Array.from({ length: 25 }, (_, index) => index + 1);

describe('技能列表分页', () => {
  it('空列表返回 0 条且页码为 1', () => {
    expect(pageCount(0, 20)).toBe(1);
    expect(clampPage(3, 0, 20)).toBe(1);
    expect(paginateSkills([], 1, 20)).toEqual([]);
  });

  it('整除时页数正确', () => {
    const forty = Array.from({ length: 40 }, (_, index) => index + 1);
    expect(pageCount(40, 20)).toBe(2);
    expect(paginateSkills(forty, 2, 20)).toEqual(forty.slice(20));
  });

  it('末页不足一页时只返回剩余条目', () => {
    expect(pageCount(25, 20)).toBe(2);
    expect(paginateSkills(items, 2, 20)).toEqual([21, 22, 23, 24, 25]);
  });

  it('越界页码钳制到最后一页', () => {
    expect(clampPage(99, 25, 20)).toBe(2);
    expect(paginateSkills(items, 99, 20)).toEqual([21, 22, 23, 24, 25]);
    expect(clampPage(0, 25, 20)).toBe(1);
  });

  it('非法页码与页大小兜底', () => {
    expect(clampPage(Number.NaN, 25, 20)).toBe(1);
    expect(pageCount(25, 0)).toBe(1);
  });

  it('每页条数选项包含默认值', () => {
    expect(PAGE_SIZE_OPTIONS).toContain(20);
    expect(PAGE_SIZE_OPTIONS).toContain(50);
    expect(PAGE_SIZE_OPTIONS).toContain(100);
  });
});