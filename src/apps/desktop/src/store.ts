import { create } from 'zustand';
import type {
  AgentId,
  AuditSuppressionEntry,
  ReadOnlyResource,
  ReadOnlyResourceKind,
  SkillRecord,
  TranslationEntry,
} from '@manage-skills/core';
import { DEFAULT_PAGE_SIZE } from './features/catalog/pagination';

export type ViewKey =
  | 'overview'
  | 'skills'
  | 'commands'
  | 'memory'
  | 'mcp'
  | 'hooks'
  | 'subagents'
  | 'audit'
  | 'conflicts'
  | 'similar'
  | 'insights'
  | 'diff'
  | 'sources'
  | 'sync'
  | 'backup'
  | 'settings';

/** 从审计页跳转到技能列表时的聚焦范围。 */
export interface AuditFocus {
  kind: string;
  label: string;
  paths: string[];
}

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
  /** 各视图当前页码（会话内保留，未出现的视图视为第 1 页） */
  pages: Partial<Record<ViewKey, number>>;
  /** 每页条数（六类资源共享，会话内保留） */
  pageSize: number;
  /** 五类只读资源各自的关键词 */
  resourceSearch: Partial<Record<ReadOnlyResourceKind, string>>;
  /** 五类只读资源各自的来源 Agent 筛选，空字符串表示全部 */
  resourceSource: Partial<Record<ReadOnlyResourceKind, AgentId | ''>>;
  /** 技能对比视图当前 Tab */
  compareTab: 'inventory' | 'conflicts';
  /** 跨根清单左右 Agent */
  compareLeftAgent: AgentId | '';
  compareRightAgent: AgentId | '';
  /** 同名冲突或相似组的选边：技能名 -> 保留的实例路径，或 'skip' */
  selections: Record<string, string>;
  /** 改名副本归档：待归档 SKILL.md 路径 -> 保留的技能路径 */
  archiveTargets: Record<string, string>;
  /** 审计页跳转后聚焦的技能路径；null 表示不聚焦 */
  auditFocus: AuditFocus | null;
  /** 已忽略的相似对（无序键 a|b），与 CLI 共享 */
  ignoredPairs: string[];
  /** 相似组展示阈值（默认 0.6），与 CLI 共享 */
  similarityThreshold: number;
  /** 已忽略的审计项，与 CLI 共享 */
  auditSuppressions: AuditSuppressionEntry[];
  /** 抑制表读写失败时的提示 */
  suppressionsError: string;
  /** 共享偏好读写失败时的提示（例如 config.json 损坏） */
  prefsError: string;
  setView: (view: ViewKey) => void;
  setSearch: (search: string) => void;
  setFilters: (filters: Partial<UiFilters>) => void;
  setPage: (view: ViewKey, page: number) => void;
  setPageSize: (pageSize: number) => void;
  setResourceSearch: (kind: ReadOnlyResourceKind, search: string) => void;
  setResourceSource: (kind: ReadOnlyResourceKind, agent: AgentId | '') => void;
  setCompareTab: (tab: 'inventory' | 'conflicts') => void;
  setCompareAgents: (left: AgentId | '', right: AgentId | '') => void;
  setAuditFocus: (focus: AuditFocus | null) => void;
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
  /** 从抑制表载入（不会触发额外的持久化语义，由调用方控制时机） */
  hydrateAuditSuppressions: (entries: AuditSuppressionEntry[]) => void;
  suppressAuditFinding: (entry: AuditSuppressionEntry) => void;
  unsuppressAuditFinding: (key: string) => void;
  setSuppressionsError: (message: string) => void;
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
  pageSize: DEFAULT_PAGE_SIZE,
  pages: {},
  resourceSearch: {},
  resourceSource: {},
  compareTab: 'inventory',
  compareLeftAgent: '',
  compareRightAgent: '',
  auditFocus: null,
  selections: {},
  archiveTargets: {},
  ignoredPairs: [],
  similarityThreshold: 0.6,
  auditSuppressions: [],
  suppressionsError: '',
  prefsError: '',
  setView: (view) => set({ view }),
  setSearch: (search) =>
    set((state) => ({ search, pages: { ...state.pages, skills: 1 } })),
  setFilters: (filters) =>
    set((state) => ({
      filters: { ...state.filters, ...filters },
      pages: { ...state.pages, skills: 1 },
    })),
  setPage: (view, page) =>
    set((state) => ({
      pages: { ...state.pages, [view]: Math.max(1, Math.floor(page) || 1) },
    })),
  setPageSize: (pageSize) => set({ pageSize, pages: {} }),
  setResourceSearch: (kind, search) =>
    set((state) => ({
      resourceSearch: { ...state.resourceSearch, [kind]: search },
      pages: { ...state.pages, [kind]: 1 },
    })),
  setResourceSource: (kind, agent) =>
    set((state) => ({
      resourceSource: { ...state.resourceSource, [kind]: agent },
      pages: { ...state.pages, [kind]: 1 },
    })),
  setCompareTab: (compareTab) => set({ compareTab }),
  setCompareAgents: (compareLeftAgent, compareRightAgent) =>
    set({ compareLeftAgent, compareRightAgent }),
  setAuditFocus: (auditFocus) =>
    set((state) => ({ auditFocus, pages: { ...state.pages, skills: 1 } })),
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
        pages: { ...state.pages, skills: 1 },
      };
    }),
  clearTags: () =>
    set((state) => ({
      filters: { ...state.filters, tags: [] },
      pages: { ...state.pages, skills: 1 },
    })),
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
  hydrateAuditSuppressions: (entries) => set({ auditSuppressions: [...entries] }),
  suppressAuditFinding: (entry) =>
    set((state) => {
      if (state.auditSuppressions.some((item) => item.key === entry.key)) return state;
      return { auditSuppressions: [...state.auditSuppressions, entry] };
    }),
  unsuppressAuditFinding: (key) =>
    set((state) => ({
      auditSuppressions: state.auditSuppressions.filter((item) => item.key !== key),
    })),
  setSuppressionsError: (message) => set({ suppressionsError: message }),
}));

export const VIEW_LABELS: Record<ViewKey, string> = {
  overview: '概览',
  skills: '技能',
  commands: '指令',
  memory: '记忆',
  mcp: 'MCP',
  hooks: 'Hooks',
  subagents: '子代理',
  audit: '审计',
  conflicts: '技能对比',
  similar: '相似组',
  insights: '主题分布',
  diff: '差异报告',
  sources: '来源审阅',
  sync: '同步队列',
  backup: '备份',
  settings: '设置',
};

interface DataState {
  skills: SkillRecord[];
  setSkills: (skills: SkillRecord[]) => void;
  /** 侧车中文译文，key = SKILL.md 绝对路径 */
  translations: Record<string, TranslationEntry>;
  setTranslations: (translations: Record<string, TranslationEntry>) => void;
  /** 非技能只读资源（commands / memory / mcp / hooks / subagents） */
  readOnlyResources: ReadOnlyResource[];
  setReadOnlyResources: (resources: ReadOnlyResource[]) => void;
}

export const useDataStore = create<DataState>((set) => ({
  skills: [],
  setSkills: (skills) => set({ skills }),
  translations: {},
  setTranslations: (translations) => set({ translations }),
  readOnlyResources: [],
  setReadOnlyResources: (readOnlyResources) => set({ readOnlyResources }),
}));
