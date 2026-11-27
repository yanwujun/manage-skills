import { useMemo } from 'react';
import { Box, Chip, List, ListItem, ListItemText, Paper, Stack, Typography } from '@mui/material';
import type { ReadOnlyResourceKind } from '@manage-skills/core';
import { useDataStore } from '../../store';

export interface ReadOnlyViewProps {
  kind: ReadOnlyResourceKind;
  title: string;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function formatTime(mtimeMs: number): string {
  if (!mtimeMs) return '—';
  return new Date(mtimeMs).toLocaleString('zh-CN', { hour12: false });
}

/** 非技能资源：列出真实扫描到的条目，明确没有编辑/同步入口。 */
export function ReadOnlyView({ kind, title }: ReadOnlyViewProps) {
  const resources = useDataStore((state) => state.readOnlyResources);
  const items = useMemo(() => resources.filter((item) => item.kind === kind), [resources, kind]);

  return (
    <Box>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
        仅供查看，不支持同步或编辑 · 共 {items.length} 项
      </Typography>

      {items.length === 0 ? (
        <Box sx={{ py: 6, textAlign: 'center' }}>
          <Typography variant="body2" color="text.secondary">
            未在各 Agent 的约定位置发现「{title}」资源
          </Typography>
        </Box>
      ) : (
        <Paper variant="outlined">
          <List dense disablePadding>
            {items.map((item) => (
              <ListItem key={item.path} divider>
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
              </ListItem>
            ))}
          </List>
        </Paper>
      )}
    </Box>
  );
}
