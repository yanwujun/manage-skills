import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  MenuItem,
  Select,
  Skeleton,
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
import { useDataStore, useUiStore } from '../../store';
import { promoteSkillToHub } from '../sources/service';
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
  const [message, setMessage] = useState('');

  const onPromote = async (record: SkillRecord): Promise<void> => {
    setMessage('');
    try {
      const result = await promoteSkillToHub(record);
      setMessage(
        `已提升 ${result.result.skillName} -> ${result.result.relativeDir}（${
          result.dirty ?? '—'
        } 个未提交文件，目标仓库需手动 commit / push）`,
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    }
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

  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    listRef.current?.scrollTo({ top: 0 });
  }, [currentPage, pageSize]);

  const selectedRecord = useMemo(
    () => skills.find((record) => record.path === selected) ?? null,
    [skills, selected],
  );

  return (
    <Box>
      {message && (
        <Typography variant="body2" color="primary" sx={{ mb: 1 }}>
          {message}
        </Typography>
      )}
      {auditFocus && (
        <Alert
          severity="info"
          sx={{ mb: 1.5 }}
          onClose={() => {
            // 清除聚焦：同时撤销跳转时写入的状态筛选，恢复显示全部技能。
            setAuditFocus(null);
            setFilters({ state: '' });
          }}
        >
          正在查看审计结果：{auditFocus.label} · {auditFocus.paths.length} 项
        </Alert>
      )}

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
          value={filters.state}
          onChange={(event) => {
            // 手动改状态即退出审计聚焦，避免与聚焦路径叠加出空列表。
            if (auditFocus) setAuditFocus(null);
            setFilters({ state: event.target.value as typeof filters.state });
          }}
        >
          <MenuItem value="">全部状态</MenuItem>
          <MenuItem value="ok">正常</MenuItem>
          <MenuItem value="invalid">invalid</MenuItem>
          <MenuItem value="stale">stale</MenuItem>
        </Select>
        <Typography variant="body2" color="text.secondary" sx={{ alignSelf: 'center' }}>
          {filtered.length} / {focused.length}
        </Typography>
      </Stack>

      <TagPanel
        skills={skills}
        selectedTags={filters.tags}
        onToggleTag={toggleTag}
        onClearTags={clearTags}
      />

      <Box
        ref={listRef}
        sx={{ maxHeight: 'calc(100vh - 380px)', minHeight: 240, overflow: 'auto', pr: 0.5 }}
      >
        {loading && skills.length === 0 ? (
          <Stack spacing={1}>
            {Array.from({ length: 6 }, (_, index) => (
              <Skeleton key={index} variant="rounded" height={78} />
            ))}
          </Stack>
        ) : paged.length === 0 ? (
          <Box sx={{ py: 6, textAlign: 'center' }}>
            <SearchOffOutlined sx={{ fontSize: 36, color: 'text.disabled', mb: 1 }} />
            <Typography variant="body2" color="text.secondary">
              {skills.length === 0 ? '尚未扫描到技能，点击下方「扫描刷新」开始盘点' : '没有匹配的技能'}
            </Typography>
            {skills.length > 0 && (
              <Button size="small" sx={{ mt: 1 }} onClick={clearAllFilters}>
                清空筛选
              </Button>
            )}
          </Box>
        ) : (
          paged.map((record) => (
            <Box key={record.path} sx={{ mb: 1, px: 0.25 }}>
              <SkillCard
                record={record}
                selected={selected === record.path}
                onSelect={() => {
                  setSelected(record.path);
                  setDetailOpen(true);
                }}
                onPromote={() => void onPromote(record)}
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
    </Box>
  );
}