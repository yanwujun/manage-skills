import { beforeEach, describe, expect, it } from 'vitest';
import {
  clampPage,
  DEFAULT_PAGE_SIZE,
  pageCount,
  paginateSkills,
  PAGE_SIZE_OPTIONS,
} from '../src/features/catalog/pagination';
import { useUiStore } from '../src/store';

const items = Array.from({ length: 25 }, (_, index) => index + 1);

beforeEach(() => {
  useUiStore.setState({
    search: '',
    filters: { source: '', state: '', tags: [] },
    pages: {},
    pageSize: DEFAULT_PAGE_SIZE,
    resourceSearch: {},
    resourceSource: {},
  });
});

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

  it('单页与多页边界', () => {
    expect(pageCount(1, 20)).toBe(1);
    expect(pageCount(20, 20)).toBe(1);
    expect(pageCount(21, 20)).toBe(2);
    expect(clampPage(5, 1, 20)).toBe(1);
    expect(clampPage(1, 21, 20)).toBe(1);
  });
});

describe('分页状态', () => {
  it('默认每页 20 条且未访问视图按第 1 页处理', () => {
    const state = useUiStore.getState();
    expect(state.pageSize).toBe(DEFAULT_PAGE_SIZE);
    expect(state.pages.skills ?? 1).toBe(1);
  });

  it('页码按视图独立保存', () => {
    useUiStore.getState().setPage('skills', 3);
    useUiStore.getState().setPage('mcp', 2);
    const state = useUiStore.getState();
    expect(state.pages.skills).toBe(3);
    expect(state.pages.mcp).toBe(2);
    expect(state.pages.commands ?? 1).toBe(1);
  });

  it('切换每页条数后所有视图页码回到第 1 页', () => {
    useUiStore.getState().setPage('skills', 3);
    useUiStore.getState().setPage('memory', 2);
    useUiStore.getState().setPageSize(50);
    const state = useUiStore.getState();
    expect(state.pageSize).toBe(50);
    expect(state.pages).toEqual({});
  });

  it('技能搜索与筛选只重置技能页码', () => {
    useUiStore.getState().setPage('skills', 3);
    useUiStore.getState().setPage('memory', 2);
    useUiStore.getState().setSearch('pdf');
    expect(useUiStore.getState().pages).toEqual({ skills: 1, memory: 2 });

    useUiStore.getState().setPage('skills', 3);
    useUiStore.getState().setFilters({ source: 'cursor' });
    expect(useUiStore.getState().pages).toEqual({ skills: 1, memory: 2 });
  });

  it('只读资源搜索与来源筛选只重置该类别页码', () => {
    useUiStore.getState().setPage('skills', 3);
    useUiStore.getState().setPage('memory', 2);
    useUiStore.getState().setResourceSearch('memory', 'rules');
    expect(useUiStore.getState().resourceSearch.memory).toBe('rules');
    expect(useUiStore.getState().pages).toEqual({ skills: 3, memory: 1 });

    useUiStore.getState().setPage('memory', 2);
    useUiStore.getState().setResourceSource('memory', 'cursor');
    expect(useUiStore.getState().resourceSource.memory).toBe('cursor');
    expect(useUiStore.getState().pages).toEqual({ skills: 3, memory: 1 });
  });
});