import { create } from 'zustand';
import type { AgentId, ReadOnlyResource, SkillRecord } from '@manage-skills/core';
import { DEFAULT_PAGE_SIZE } from './features/catalog/pagination';

export type ViewKey =
  | 'skills'
  | 'commands'
  | 'memory'
  | 'mcp'
  | 'hooks'
  | 'subagents'
  | 'conflicts'
  | 'similar'
  | 'sources'
  | 'sync'
  | 'settings';

export interface UiFilters {
  /** Agent 名，或 `repo:<sourceId>` 表示某个只读来源 */
  source: string;
  state: '' | 'ok' | 'invalid' | 'stale' | 'drift';
  tags: string[];
}

interface UiState {
  view: ViewKey;
  search: string;
  filters: UiFilters;
  /** 技能列表当前页（会话内保留） */
  page: number;
  /** 技能列表每页条数（会话内保留） */
  pageSize: number;
  /** 技能对比视图当前 Tab */
  compareTab: 'inventory' | 'conflicts';
  /** 跨根清单左右 Agent */
  compareLeftAgent: AgentId | '';
  compareRightAgent: AgentId | '';
  /** 同名冲突或相似组的选边：技能名 -> 保留的实例路径，或 'skip' */
  selections: Record<string, string>;
  /** 改名副本归档：待归档 SKILL.md 路径 -> 保留的技能路径 */
  archiveTargets: Record<string, string>;
  /** 已忽略的相似对（无序键 a|b），与 CLI 共享 */
  ignoredPairs: string[];
  /** 相似组展示阈值（默认 0.6），与 CLI 共享 */
  similarityThreshold: number;
  /** 共享偏好读写失败时的提示（例如 config.json 损坏） */
  prefsError: string;
  setView: (view: ViewKey) => void;
  setSearch: (search: string) => void;
  setFilters: (filters: Partial<UiFilters>) => void;
  setPage: (page: number) => void;
  setPageSize: (pageSize: number) => void;
  setCompareTab: (tab: 'inventory' | 'conflicts') => void;
  setCompareAgents: (left: AgentId | '', right: AgentId | '') => void;
  toggleTag: (tag: string) => void;
  clearTags: () => void;
  resetFilters: () => void;
  setSelection: (name: string, value: string) => void;
  clearSelection: (name: string) => void;
  archiveTarget: (targetPath: string, keepPath: string) => void;
  clearArchiveTargets: (targetPaths: string[]) => void;
  ignorePair: (a: string, b: string) => void;
  unignorePair: (key: string) => void;
  setSimilarityThreshold: (threshold: number) => void;
  /** 从共享配置载入偏好（不会触发额外的持久化语义，由调用方控制时机） */
  hydratePrefs: (prefs: { ignoredPairs: string[]; showThreshold: number }) => void;
  setPrefsError: (message: string) => void;
}

export function makePairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

const EMPTY_FILTERS: UiFilters = { source: '', state: '', tags: [] };

export const useUiStore = create<UiState>((set) => ({
  view: 'skills',
  search: '',
  filters: EMPTY_FILTERS,
  page: 1,
  pageSize: DEFAULT_PAGE_SIZE,
  compareTab: 'inventory',
  compareLeftAgent: '',
  compareRightAgent: '',
  selections: {},
  archiveTargets: {},
  ignoredPairs: [],
  similarityThreshold: 0.6,
  prefsError: '',
  setView: (view) => set({ view }),
  setSearch: (search) => set({ search, page: 1 }),
  setFilters: (filters) =>
    set((state) => ({ filters: { ...state.filters, ...filters }, page: 1 })),
  setPage: (page) => set({ page: Math.max(1, Math.floor(page) || 1) }),
  setPageSize: (pageSize) => set({ pageSize, page: 1 }),
  setCompareTab: (compareTab) => set({ compareTab }),
  setCompareAgents: (compareLeftAgent, compareRightAgent) =>
    set({ compareLeftAgent, compareRightAgent }),
  toggleTag: (tag) =>
    set((state) => {
      const has = state.filters.tags.includes(tag);
      return {
        filters: {
          ...state.filters,
          tags: has
            ? state.filters.tags.filter((item) => item !== tag)
            : [...state.filters.tags, tag],
        },
        page: 1,
      };
    }),
  clearTags: () =>
    set((state) => ({ filters: { ...state.filters, tags: [] }, page: 1 })),
  resetFilters: () => set({ filters: EMPTY_FILTERS }),
  setSelection: (name, value) =>
    set((state) => ({ selections: { ...state.selections, [name]: value } })),
  clearSelection: (name) =>
    set((state) => {
      const next = { ...state.selections };
      delete next[name];
      return { selections: next };
    }),
  archiveTarget: (targetPath, keepPath) =>
    set((state) => ({ archiveTargets: { ...state.archiveTargets, [targetPath]: keepPath } })),
  clearArchiveTargets: (targetPaths) =>
    set((state) => {
      const next = { ...state.archiveTargets };
      for (const path of targetPaths) delete next[path];
      return { archiveTargets: next };
    }),
  ignorePair: (a, b) =>
    set((state) => {
      const key = makePairKey(a, b);
      if (state.ignoredPairs.includes(key)) return state;
      return { ignoredPairs: [...state.ignoredPairs, key] };
    }),
  unignorePair: (key) =>
    set((state) => ({
      ignoredPairs: state.ignoredPairs.filter((item) => item !== key),
    })),
  setSimilarityThreshold: (threshold) =>
    set({ similarityThreshold: Math.max(0.1, Math.min(1, Number(threshold.toFixed(2)))) }),
  hydratePrefs: (prefs) =>
    set({ ignoredPairs: [...prefs.ignoredPairs], similarityThreshold: prefs.showThreshold }),
  setPrefsError: (message) => set({ prefsError: message }),
}));

export const VIEW_LABELS: Record<ViewKey, string> = {
  skills: '技能',
  commands: '指令',
  memory: '记忆',
  mcp: 'MCP',
  hooks: 'Hooks',
  subagents: '子代理',
  conflicts: '技能对比',
  similar: '相似组',
  sources: '来源审阅',
  sync: '同步队列',
  settings: '设置',
};

interface DataState {
  skills: SkillRecord[];
  setSkills: (skills: SkillRecord[]) => void;
  /** 非技能只读资源（commands / memory / mcp / hooks / subagents） */
  readOnlyResources: ReadOnlyResource[];
  setReadOnlyResources: (resources: ReadOnlyResource[]) => void;
}

export const useDataStore = create<DataState>((set) => ({
  skills: [],
  setSkills: (skills) => set({ skills }),
  readOnlyResources: [],
  setReadOnlyResources: (readOnlyResources) => set({ readOnlyResources }),
}));
