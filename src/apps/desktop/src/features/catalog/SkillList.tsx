import { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Button, MenuItem, Select, Stack, TextField, Typography } from '@mui/material';
import { effectiveTags, type SkillRecord } from '@manage-skills/core';
import { useDataStore, useUiStore } from '../../store';
import { promoteSkillToHub } from '../sources/service';
import { SkillCard } from './SkillCard';
import { SkillDetailDrawer } from './SkillDetailDrawer';
import { TagPanel } from './TagPanel';
import {
  PAGE_SIZE_OPTIONS,
  clampPage,
  pageCount,
  paginateSkills,
} from './pagination';

/** 列表筛选：关键词、来源（Agent 或 repo:<sourceId>）、状态与标签。 */
export function filterSkills(
  skills: SkillRecord[],
  search: string,
  filters: { source: string; state: string; tags: string[] },
): SkillRecord[] {
  const keyword = search.trim().toLowerCase();
  return skills.filter((record) => {
    const name = record.frontmatter.name ?? record.relativePath;
    if (
      keyword &&
      !name.toLowerCase().includes(keyword) &&
      !(record.frontmatter.description ?? '').toLowerCase().includes(keyword)
    ) {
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

export function SkillList() {
  const skills = useDataStore((state) => state.skills);
  const search = useUiStore((state) => state.search);
  const setSearch = useUiStore((state) => state.setSearch);
  const filters = useUiStore((state) => state.filters);
  const setFilters = useUiStore((state) => state.setFilters);
  const toggleTag = useUiStore((state) => state.toggleTag);
  const clearTags = useUiStore((state) => state.clearTags);
  const page = useUiStore((state) => state.page);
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

  const filtered = useMemo(
    () => filterSkills(skills, search, filters),
    [skills, search, filters],
  );

  const totalPages = pageCount(filtered.length, pageSize);
  const currentPage = clampPage(page, filtered.length, pageSize);
  const paged = useMemo(
    () => paginateSkills(filtered, currentPage, pageSize),
    [filtered, currentPage, pageSize],
  );

  useEffect(() => {
    if (page !== currentPage) setPage(currentPage);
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
          <MenuItem value="claude-code">Claude Code</MenuItem>
          <MenuItem value="cursor">Cursor</MenuItem>
          <MenuItem value="codex">Codex</MenuItem>
          <MenuItem value="hermes">Hermes</MenuItem>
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
          onChange={(event) => setFilters({ state: event.target.value as typeof filters.state })}
        >
          <MenuItem value="">全部状态</MenuItem>
          <MenuItem value="ok">正常</MenuItem>
          <MenuItem value="invalid">invalid</MenuItem>
          <MenuItem value="stale">stale</MenuItem>
        </Select>
        <Typography variant="body2" color="text.secondary" sx={{ alignSelf: 'center' }}>
          {filtered.length} / {skills.length}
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
        {paged.length === 0 ? (
          <Box sx={{ py: 6, textAlign: 'center' }}>
            <Typography variant="body2" color="text.secondary">
              没有匹配的技能
            </Typography>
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

      <Stack
        direction="row"
        spacing={1}
        alignItems="center"
        justifyContent="flex-end"
        sx={{ mt: 1.5, flexWrap: 'wrap' }}
      >
        <Typography variant="body2" color="text.secondary">
          共 {filtered.length} 条 · 第 {currentPage} / {totalPages} 页
        </Typography>
        <Select
          size="small"
          value={pageSize}
          onChange={(event) => setPageSize(Number(event.target.value))}
          aria-label="每页条数"
        >
          {PAGE_SIZE_OPTIONS.map((size) => (
            <MenuItem key={size} value={size}>
              {size} 条/页
            </MenuItem>
          ))}
        </Select>
        <Button
          size="small"
          variant="outlined"
          disabled={currentPage <= 1}
          onClick={() => setPage(currentPage - 1)}
        >
          上一页
        </Button>
        <Button
          size="small"
          variant="outlined"
          disabled={currentPage >= totalPages}
          onClick={() => setPage(currentPage + 1)}
        >
          下一页
        </Button>
      </Stack>

      <SkillDetailDrawer
        record={selectedRecord}
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
      />
    </Box>
  );
}