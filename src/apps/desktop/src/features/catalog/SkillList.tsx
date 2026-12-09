import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  MenuItem,
  Select,
  Skeleton,
  Snackbar,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import SearchOffOutlined from '@mui/icons-material/SearchOffOutlined';
import {
  REGISTERED_ADAPTERS,
  effectiveTags,
  translationFor,
  type SkillRecord,
  type TranslationEntry,
} from '@manage-skills/core';
import { EmptyState } from '../../components/EmptyState';
import { useDataStore, useUiStore } from '../../store';
import { hasTargetRepo, promoteSkillToHub } from '../sources/service';
import { recordName } from '../sync/queue';
import { SkillCard } from './SkillCard';
import { SkillDetailDrawer } from './SkillDetailDrawer';
import { TagPanel } from './TagPanel';
import { ListPagination } from './ListPagination';
import { clampPage, paginateSkills } from './pagination';

const AGENT_LABELS: Record<string, string> = {
  'claude-code': 'Claude Code',
  cursor: 'Cursor',
  codex: 'Codex',
  hermes: 'Hermes',
};

/** 列表筛选：关键词、来源（Agent 或 repo:<sourceId>）、状态与标签。 */
export function filterSkills(
  skills: SkillRecord[],
  search: string,
  filters: { source: string; state: string; tags: string[] },
  translations: Record<string, TranslationEntry> = {},
): SkillRecord[] {
  const keyword = search.trim().toLowerCase();
  return skills.filter((record) => {
    const name = record.frontmatter.name ?? record.relativePath;
    const translation = translationFor(translations, record);
    const haystack = [
      name,
      record.frontmatter.description ?? '',
      translation?.nameZh ?? '',
      translation?.descriptionZh ?? '',
    ]
      .join('\n')
      .toLowerCase();
    if (keyword && !haystack.includes(keyword)) {
      return false;
    }
    if (filters.source) {
      if (filters.source.startsWith('repo:')) {
        if (record.sourceId !== filters.source.slice('repo:'.length)) return false;
      } else if (record.agent !== filters.source) {
        return false;
      }
    }
    if (filters.state === 'invalid' && record.status !== 'invalid') return false;
    if (filters.state === 'stale' && !record.stale) return false;
    if (filters.state === 'ok' && (record.status === 'invalid' || record.stale)) return false;
    if (filters.tags.length > 0) {
      const tags = new Set(effectiveTags(record));
      if (!filters.tags.every((tag) => tags.has(tag))) return false;
    }
    return true;
  });
}

export function SkillList({ loading = false }: { loading?: boolean }) {
  const skills = useDataStore((state) => state.skills);
  const translations = useDataStore((state) => state.translations);
  const search = useUiStore((state) => state.search);
  const setSearch = useUiStore((state) => state.setSearch);
  const filters = useUiStore((state) => state.filters);
  const setFilters = useUiStore((state) => state.setFilters);
  const toggleTag = useUiStore((state) => state.toggleTag);
  const clearTags = useUiStore((state) => state.clearTags);
  const resetFilters = useUiStore((state) => state.resetFilters);
  const auditFocus = useUiStore((state) => state.auditFocus);
  const setAuditFocus = useUiStore((state) => state.setAuditFocus);
  const page = useUiStore((state) => state.pages.skills ?? 1);
  const pageSize = useUiStore((state) => state.pageSize);
  const setPage = useUiStore((state) => state.setPage);
  const setPageSize = useUiStore((state) => state.setPageSize);
  const [selected, setSelected] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [notice, setNotice] = useState<{ text: string; severity: 'success' | 'error' } | null>(null);
  const [canPromote, setCanPromote] = useState(false);
  const selections = useUiStore((state) => state.selections);
  const archiveTargets = useUiStore((state) => state.archiveTargets);

  useEffect(() => {
    let cancelled = false;
    void hasTargetRepo().then((configured) => {
      if (!cancelled) setCanPromote(configured);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const onPromote = async (record: SkillRecord): Promise<void> => {
    setNotice(null);
    try {
      const result = await promoteSkillToHub(record);
      setNotice({
        text: `已提升 ${result.result.skillName} -> ${result.result.relativeDir}（${
          result.dirty ?? '—'
        } 个未提交文件，目标仓库需手动 commit / push）`,
        severity: 'success',
      });
    } catch (error) {
      setNotice({
        text: error instanceof Error ? error.message : String(error),
        severity: 'error',
      });
    }
  };

  const queuedState = (record: SkillRecord): 'keep' | 'archive' | null => {
    if (archiveTargets[record.path]) return 'archive';
    const keepPath = selections[recordName(record)];
    if (keepPath && keepPath !== 'skip' && keepPath === record.path) return 'keep';
    return null;
  };

  const repoOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const record of skills) {
      if (record.sourceId) map.set(record.sourceId, record.sourceLabel ?? record.sourceUrl ?? record.sourceId);
    }
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [skills]);

  // 来源选项随索引变化：选中的仓库源若已不存在，回落到「全部来源」，不留悬空筛选。
  useEffect(() => {
    const valid = new Set<string>([
      '',
      ...REGISTERED_ADAPTERS,
      ...repoOptions.map(([id]) => `repo:${id}`),
    ]);
    if (!valid.has(filters.source)) setFilters({ source: '' });
  }, [filters.source, repoOptions, setFilters]);

  const focused = useMemo(() => {
    if (!auditFocus) return skills;
    const paths = new Set(auditFocus.paths);
    return skills.filter((record) => paths.has(record.path));
  }, [skills, auditFocus]);

  const filtered = useMemo(
    () => filterSkills(focused, search, filters, translations),
    [focused, search, filters, translations],
  );

  const clearAllFilters = (): void => {
    setSearch('');
    resetFilters();
    clearTags();
    setAuditFocus(null);
  };

  const currentPage = clampPage(page, filtered.length, pageSize);
  const paged = useMemo(
    () => paginateSkills(filtered, currentPage, pageSize),
    [filtered, currentPage, pageSize],
  );

  useEffect(() => {
    if (page !== currentPage) setPage('skills', currentPage);
  }, [page, currentPage, setPage]);

  const selectedRecord = useMemo(
    () => skills.find((record) => record.path === selected) ?? null,
    [skills, selected],
  );

  return (
    <Box>
      <Stack direction="row" spacing={1} sx={{ mb: 1.5, flexWrap: 'wrap' }}>
        <TextField
          size="small"
          placeholder="搜索名称或描述…"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          sx={{ minWidth: 220 }}
        />
        <Select
          size="small"
          displayEmpty
          value={filters.source}
          onChange={(event) => setFilters({ source: event.target.value })}
        >
          <MenuItem value="">全部来源</MenuItem>
          {REGISTERED_ADAPTERS.map((id) => (
            <MenuItem key={id} value={id}>
              {AGENT_LABELS[id] ?? id}
            </MenuItem>
          ))}
          {repoOptions.map(([id, label]) => (
            <MenuItem key={id} value={`repo:${id}`}>
              {label}
            </MenuItem>
          ))}
        </Select>
        <Select
          size="small"
          displayEmpty
          value={auditFocus ? `audit:${auditFocus.kind}` : filters.state}
          onChange={(event) => {
            const value = event.target.value;
            // 当前审计类别本身不需要切换；选择其它状态即退出审计聚焦。
            if (value.startsWith('audit:')) return;
            if (auditFocus) setAuditFocus(null);
            setFilters({ state: value as typeof filters.state });
          }}
        >
          <MenuItem value="">全部状态</MenuItem>
          {auditFocus && (
            <MenuItem value={`audit:${auditFocus.kind}`}>{auditFocus.label}</MenuItem>
          )}
          <MenuItem value="ok">正常</MenuItem>
          <MenuItem value="invalid">invalid</MenuItem>
          <MenuItem value="stale">stale</MenuItem>
        </Select>
        <Typography variant="body2" color="text.secondary" sx={{ alignSelf: 'center' }}>
          匹配 {filtered.length} / {focused.length} 条
        </Typography>
      </Stack>

      <TagPanel
        skills={skills}
        selectedTags={filters.tags}
        onToggleTag={toggleTag}
        onClearTags={clearTags}
      />

      <Box sx={{ minHeight: 240 }}>
        {loading && skills.length === 0 ? (
          <Stack spacing={1}>
            {Array.from({ length: 6 }, (_, index) => (
              <Skeleton key={index} variant="rounded" height={78} />
            ))}
          </Stack>
        ) : paged.length === 0 ? (
          <EmptyState
            plain
            icon={<SearchOffOutlined />}
            title={skills.length === 0 ? '尚未扫描到技能' : '没有匹配的技能'}
            description={
              skills.length === 0
                ? '点击右上角「扫描刷新」开始盘点本地与已配置来源中的技能。'
                : '当前关键词、来源、状态或标签的组合没有命中任何技能。'
            }
            action={
              skills.length > 0 ? (
                <Button size="small" variant="outlined" onClick={clearAllFilters}>
                  清空筛选
                </Button>
              ) : undefined
            }
          />
        ) : (
          paged.map((record) => (
            <Box key={record.path} sx={{ mb: 1, px: 0.25 }}>
              <SkillCard
                record={record}
                selected={selected === record.path}
                queued={queuedState(record)}
                canPromote={canPromote}
                onSelect={() => {
                  setSelected(record.path);
                  setDetailOpen(true);
                }}
                onPromote={() => void onPromote(record)}
                onNotify={(text, severity = 'success') => setNotice({ text, severity })}
              />
            </Box>
          ))
        )}
      </Box>

      <ListPagination
        total={filtered.length}
        page={currentPage}
        pageSize={pageSize}
        onPageChange={(next) => setPage('skills', next)}
        onPageSizeChange={setPageSize}
      />

      <SkillDetailDrawer
        record={selectedRecord}
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
      />

      <Snackbar
        open={Boolean(notice)}
        autoHideDuration={4000}
        onClose={() => setNotice(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert severity={notice?.severity ?? 'info'} variant="filled" onClose={() => setNotice(null)}>
          {notice?.text}
        </Alert>
      </Snackbar>
    </Box>
  );
}