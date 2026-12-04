import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Chip,
  List,
  ListItemButton,
  ListItemText,
  MenuItem,
  Paper,
  Select,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import type { AgentId, ReadOnlyResource, ReadOnlyResourceKind } from '@manage-skills/core';
import { useDataStore, useUiStore } from '../../store';
import { ListPagination } from './ListPagination';
import { ResourceDetailDrawer } from './ResourceDetailDrawer';
import { clampPage, paginateSkills } from './pagination';
import { filterResources } from './resource-filter';
import { formatSize, formatTime } from './resource-format';

export interface ReadOnlyViewProps {
  kind: ReadOnlyResourceKind;
  title: string;
}

/** 非技能资源：搜索、来源筛选、分页与只读详情；不提供编辑/同步入口。 */
export function ReadOnlyView({ kind, title }: ReadOnlyViewProps) {
  const resources = useDataStore((state) => state.readOnlyResources);
  const search = useUiStore((state) => state.resourceSearch[kind] ?? '');
  const source = useUiStore((state) => state.resourceSource[kind] ?? '');
  const page = useUiStore((state) => state.pages[kind] ?? 1);
  const pageSize = useUiStore((state) => state.pageSize);
  const setPage = useUiStore((state) => state.setPage);
  const setPageSize = useUiStore((state) => state.setPageSize);
  const setResourceSearch = useUiStore((state) => state.setResourceSearch);
  const setResourceSource = useUiStore((state) => state.setResourceSource);

  const [selected, setSelected] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  const items = useMemo(() => resources.filter((item) => item.kind === kind), [resources, kind]);
  const agentOptions = useMemo(
    () => [...new Set(items.map((item) => item.agent))].sort(),
    [items],
  );
  const filtered = useMemo(() => filterResources(items, search, source), [items, search, source]);

  const currentPage = clampPage(page, filtered.length, pageSize);
  const paged = useMemo(
    () => paginateSkills(filtered, currentPage, pageSize),
    [filtered, currentPage, pageSize],
  );

  useEffect(() => {
    if (page !== currentPage) setPage(kind, currentPage);
  }, [kind, page, currentPage, setPage]);

  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    listRef.current?.scrollTo({ top: 0 });
  }, [kind, currentPage, pageSize]);

  useEffect(() => {
    setSelected(null);
    setDetailOpen(false);
  }, [kind]);

  const selectedItem = useMemo(
    () => items.find((item) => item.path === selected) ?? null,
    [items, selected],
  );

  const clearFilters = (): void => {
    setResourceSearch(kind, '');
    setResourceSource(kind, '');
  };

  return (
    <Box>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
        仅供查看，不支持同步或编辑 · 共 {items.length} 项
      </Typography>

      <Stack direction="row" spacing={1} sx={{ mb: 1.5, flexWrap: 'wrap' }}>
        <TextField
          size="small"
          placeholder="搜索名称或路径…"
          value={search}
          onChange={(event) => setResourceSearch(kind, event.target.value)}
          sx={{ minWidth: 220 }}
        />
        <Select
          size="small"
          displayEmpty
          value={source}
          onChange={(event) => setResourceSource(kind, event.target.value as AgentId | '')}
        >
          <MenuItem value="">全部来源</MenuItem>
          {agentOptions.map((agent) => (
            <MenuItem key={agent} value={agent}>
              {agent}
            </MenuItem>
          ))}
        </Select>
        <Typography variant="body2" color="text.secondary" sx={{ alignSelf: 'center' }}>
          {filtered.length} / {items.length}
        </Typography>
      </Stack>

      {items.length === 0 ? (
        <Box sx={{ py: 6, textAlign: 'center' }}>
          <Typography variant="body2" color="text.secondary">
            未在各 Agent 的约定位置发现「{title}」资源
          </Typography>
        </Box>
      ) : filtered.length === 0 ? (
        <Box sx={{ py: 6, textAlign: 'center' }}>
          <Typography variant="body2" color="text.secondary">
            没有匹配的条目，试试清空关键词或切换来源
          </Typography>
          {(search || source) && (
            <Typography
              component="button"
              variant="body2"
              onClick={clearFilters}
              sx={{
                mt: 1,
                border: 0,
                bgcolor: 'transparent',
                color: 'primary.main',
                cursor: 'pointer',
                fontSize: 'inherit',
              }}
            >
              清空筛选
            </Typography>
          )}
        </Box>
      ) : (
        <>
          <Box ref={listRef} sx={{ maxHeight: 'calc(100vh - 380px)', minHeight: 240, overflow: 'auto' }}>
            <Paper variant="outlined">
              <List dense disablePadding>
                {paged.map((item: ReadOnlyResource) => (
                  <ListItemButton
                    key={item.path}
                    divider
                    selected={selected === item.path}
                    onClick={() => {
                      setSelected(item.path);
                      setDetailOpen(true);
                    }}
                  >
                    <ListItemText
                      primary={
                        <Stack direction="row" spacing={1} alignItems="center">
                          <Typography variant="body2" sx={{ fontWeight: 500 }}>
                            {item.name}
                          </Typography>
                          <Chip size="small" variant="outlined" label={item.agent} />
                        </Stack>
                      }
                      secondary={`${item.path} · ${formatSize(item.size)} · ${formatTime(item.mtimeMs)}`}
                      secondaryTypographyProps={{ noWrap: true, title: item.path }}
                    />
                  </ListItemButton>
                ))}
              </List>
            </Paper>
          </Box>

          <ListPagination
            total={filtered.length}
            page={currentPage}
            pageSize={pageSize}
            onPageChange={(next) => setPage(kind, next)}
            onPageSizeChange={setPageSize}
          />
        </>
      )}

      <ResourceDetailDrawer
        item={selectedItem}
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
      />
    </Box>
  );
}