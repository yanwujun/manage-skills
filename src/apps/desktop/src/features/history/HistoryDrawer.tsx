import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Chip,
  CircularProgress,
  Divider,
  Drawer,
  List,
  ListItemButton,
  ListItemText,
  Stack,
  Typography,
} from '@mui/material';
import type { HistoryEntry, SkillRecord } from '@manage-skills/core';
import { loadHistoryData, readSnapshot } from '../../api/history';
import { SideBySideDiff } from '../compare/SideBySideDiff';
import { causeLabel, entriesForSkill, formatHistoryTime, pairAt } from './history-model';

export interface HistoryDrawerProps {
  record: SkillRecord | null;
  open: boolean;
  onClose: () => void;
}

/** 只读版本历史：时间线 + 相邻两版双栏对比；升号仍由 CLI 完成。 */
export function HistoryDrawer({ record, open, onClose }: HistoryDrawerProps) {
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [blobsDir, setBlobsDir] = useState('');
  const [selected, setSelected] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [olderText, setOlderText] = useState<string | null>(null);
  const [newerText, setNewerText] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !record) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    setSelected(0);
    setEntries([]);
    setOlderText(null);
    setNewerText(null);
    void loadHistoryData()
      .then((data) => {
        if (cancelled) return;
        setBlobsDir(data.blobsDir);
        setEntries(entriesForSkill(data.entries, record));
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, record]);

  const pair = useMemo(() => pairAt(entries, selected), [entries, selected]);

  useEffect(() => {
    if (!open || !pair.newer) return;
    let cancelled = false;
    setOlderText(null);
    setNewerText(null);
    const load = async (): Promise<void> => {
      const newer = await readSnapshot(blobsDir, pair.newer!.hash);
      const older = pair.older ? await readSnapshot(blobsDir, pair.older.hash) : '';
      if (cancelled) return;
      setNewerText(newer);
      setOlderText(pair.older ? older : null);
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [open, blobsDir, pair.newer, pair.older]);

  const name = record
    ? record.frontmatter.name ?? record.relativePath
    : '';

  return (
    <Drawer
      anchor="right"
      open={open}
      onClose={onClose}
      slotProps={{ paper: { sx: { width: 900, maxWidth: '100vw' } } }}
    >
      <Box sx={{ p: 2, display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
        <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
          <Box>
            <Typography variant="h6">版本历史</Typography>
            <Typography variant="caption" color="text.secondary">
              {name}
            </Typography>
          </Box>
          <Typography
            component="button"
            variant="body2"
            onClick={onClose}
            sx={{ border: 0, bgcolor: 'transparent', color: 'primary.main', cursor: 'pointer' }}
          >
            关闭
          </Typography>
        </Stack>

        <Divider sx={{ my: 1.5 }} />

        {error && <Alert severity="error">{error}</Alert>}

        {loading ? (
          <Stack direction="row" spacing={1} alignItems="center">
            <CircularProgress size={18} />
            <Typography variant="body2" color="text.secondary">
              正在读取版本历史…
            </Typography>
          </Stack>
        ) : entries.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            暂无历史记录。执行一次扫描后，内容变化会自动记录到版本历史。
          </Typography>
        ) : (
          <>
            <Box sx={{ maxHeight: 190, overflow: 'auto', border: 1, borderColor: 'divider', borderRadius: 1 }}>
              <List dense disablePadding>
                {entries.map((entry, index) => (
                  <ListItemButton
                    key={`${entry.hash}-${entry.recordedAt}-${index}`}
                    divider={index < entries.length - 1}
                    selected={index === selected}
                    onClick={() => setSelected(index)}
                  >
                    <ListItemText
                      primary={
                        <Stack direction="row" spacing={1} alignItems="center" sx={{ flexWrap: 'wrap' }}>
                          <Typography variant="body2" sx={{ fontWeight: 500 }}>
                            {entry.version ? `v${entry.version}` : '未标版本'}
                          </Typography>
                          <Chip size="small" variant="outlined" label={causeLabel(entry.cause)} />
                          <Typography variant="caption" color="text.secondary">
                            {formatHistoryTime(entry.recordedAt)}
                          </Typography>
                        </Stack>
                      }
                      secondary={`${entry.hash.slice(0, 12)} · ${entry.path}${entry.note ? ` · ${entry.note}` : ''}`}
                      secondaryTypographyProps={{ noWrap: true, title: entry.path }}
                    />
                  </ListItemButton>
                ))}
              </List>
            </Box>

            <Divider sx={{ my: 1.5 }} />

            {!pair.newer ? (
              <Typography variant="body2" color="text.secondary">
                选择一条历史记录查看快照。
              </Typography>
            ) : olderText === null && pair.older ? (
              <Stack direction="row" spacing={1} alignItems="center">
                <CircularProgress size={18} />
                <Typography variant="body2" color="text.secondary">
                  正在读取快照…
                </Typography>
              </Stack>
            ) : pair.older ? (
              <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
                <SideBySideDiff
                  left={{ path: pair.older.path, text: olderText }}
                  right={{ path: pair.newer.path, text: newerText ?? '' }}
                />
              </Box>
            ) : (
              <Box
                component="pre"
                sx={{
                  m: 0,
                  p: 1.5,
                  flex: 1,
                  minHeight: 0,
                  overflow: 'auto',
                  bgcolor: 'action.hover',
                  borderRadius: 1,
                  fontFamily: 'monospace',
                  fontSize: 13,
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                }}
              >
                {newerText ?? '读取快照…'}
              </Box>
            )}
          </>
        )}

        <Typography variant="caption" color="text.secondary" sx={{ mt: 1 }}>
          只读查看；需要升号时在 CLI 执行 manage-skills version bump。
        </Typography>
      </Box>
    </Drawer>
  );
}