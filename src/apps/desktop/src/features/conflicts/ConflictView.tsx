import { useEffect, useMemo, useState } from 'react';
import {
  Box,
  Button,
  Chip,
  CircularProgress,
  Divider,
  List,
  ListItemButton,
  ListItemText,
  Paper,
  Stack,
  Typography,
} from '@mui/material';
import { useDataStore, useUiStore } from '../../store';
import CallSplitOutlined from '@mui/icons-material/CallSplitOutlined';
import { EmptyState } from '../../components/EmptyState';
import { readTextForDisplay } from '../../api/fs';
import { SideBySideDiff } from '../compare/SideBySideDiff';
import { buildConflicts } from './conflicts';

interface DiffState {
  key: string;
  loading: boolean;
  leftText: string | null;
  rightText: string | null;
  leftError?: string;
  rightError?: string;
}

export function ConflictView() {
  const skills = useDataStore((state) => state.skills);
  const selections = useUiStore((state) => state.selections);
  const setSelection = useUiStore((state) => state.setSelection);
  const clearSelection = useUiStore((state) => state.clearSelection);
  const setView = useUiStore((state) => state.setView);

  const groups = useMemo(() => buildConflicts(skills), [skills]);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [diff, setDiff] = useState<DiffState | null>(null);

  const group = groups.find((item) => item.key === activeKey) ?? groups[0];

  useEffect(() => {
    if (!group || group.sides.length < 2) return;
    const [left, right] = group.sides;
    if (!left || !right) return;
    let cancelled = false;
    setDiff({ key: group.key, loading: true, leftText: null, rightText: null });
    void Promise.allSettled([readTextForDisplay(left.path), readTextForDisplay(right.path)]).then(
      ([leftResult, rightResult]) => {
        if (cancelled) return;
        setDiff({
          key: group.key,
          loading: false,
          leftText: leftResult.status === 'fulfilled' ? leftResult.value : null,
          rightText: rightResult.status === 'fulfilled' ? rightResult.value : null,
          ...(leftResult.status === 'rejected'
            ? { leftError: leftResult.reason instanceof Error ? leftResult.reason.message : String(leftResult.reason) }
            : {}),
          ...(rightResult.status === 'rejected'
            ? { rightError: rightResult.reason instanceof Error ? rightResult.reason.message : String(rightResult.reason) }
            : {}),
        });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [group]);

  if (groups.length === 0) {
    return (
      <EmptyState
        icon={<CallSplitOutlined />}
        title="没有加载冲突"
        description="当前索引中没有跨 Agent 的同名差异。跨根清单提供更完整的左右对照视图。"
        action={
          <Button size="small" variant="outlined" onClick={() => setView('diff')}>
            去跨根清单
          </Button>
        }
      />
    );
  }

  const selectedCount = Object.keys(selections).length;
  const currentDiff = diff && group && diff.key === group.key ? diff : null;

  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: '240px 1fr', gap: 2 }}>
      <List dense sx={{ borderRight: 1, borderColor: 'divider', pr: 1 }}>
        {groups.map((item) => (
          <ListItemButton
            key={item.key}
            selected={item.key === group?.key}
            onClick={() => setActiveKey(item.key)}
            sx={{ borderRadius: 1 }}
          >
            <ListItemText
              primary={item.name}
              secondary={`${item.agent} · ${item.sides.length} 个版本${selections[item.key] ? ' · 已选' : ''}`}
            />
          </ListItemButton>
        ))}
      </List>

      <Box>
        {group && (
          <>
            <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
              <Typography variant="subtitle1">{group.name}</Typography>
              <Chip size="small" label={group.agent} />
              <Chip size="small" label={`${group.sides.length} 个版本`} />
              {selections[group.key] && (
                <Chip
                  size="small"
                  color="primary"
                  label={selections[group.key] === 'skip' ? '已标记跳过' : '已选择保留'}
                />
              )}
            </Stack>

            <Stack direction="row" spacing={1.5} sx={{ flexWrap: 'wrap', gap: 1.5, mb: 1.5 }}>
              {group.sides.map((side) => (
                <Paper key={side.path} variant="outlined" sx={{ p: 1.5, flex: 1, minWidth: 220 }}>
                  <Stack direction="row" spacing={0.5} alignItems="center">
                    <Typography variant="caption" color="text.secondary">
                      {side.agent} · {side.instanceId}
                    </Typography>
                    {side.link === 'symlink' && <Chip size="small" color="info" label="symlink" />}
                  </Stack>
                  <Typography variant="body2" sx={{ fontFamily: 'monospace', mt: 0.5 }}>
                    {side.hash.slice(0, 12)}
                  </Typography>
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                    {new Date(side.mtimeMs).toLocaleString()}
                  </Typography>
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', wordBreak: 'break-all' }}>
                    {side.path}
                  </Typography>
                  <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
                    <Button
                      size="small"
                      variant={selections[group.key] === side.path ? 'contained' : 'outlined'}
                      onClick={() => setSelection(group.key, side.path)}
                    >
                      保留此版本
                    </Button>
                  </Stack>
                </Paper>
              ))}
            </Stack>

            <Divider sx={{ my: 1.5 }} />

            {currentDiff?.loading && (
              <Stack direction="row" spacing={1} alignItems="center">
                <CircularProgress size={18} />
                <Typography variant="body2" color="text.secondary">
                  正在读取两侧文件…
                </Typography>
              </Stack>
            )}
            {currentDiff && !currentDiff.loading && group.sides[0] && group.sides[1] && (
              <SideBySideDiff
                left={{
                  path: group.sides[0].path,
                  text: currentDiff.leftText,
                  error: currentDiff.leftError,
                  mtimeMs: group.sides[0].mtimeMs,
                  hash: group.sides[0].hash,
                }}
                right={{
                  path: group.sides[1].path,
                  text: currentDiff.rightText,
                  error: currentDiff.rightError,
                  mtimeMs: group.sides[1].mtimeMs,
                  hash: group.sides[1].hash,
                }}
              />
            )}

            <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
              <Button size="small" onClick={() => setSelection(group.key, 'skip')}>
                标记跳过
              </Button>
              <Button
                size="small"
                onClick={() => clearSelection(group.key)}
                disabled={!selections[group.key]}
              >
                撤销选择
              </Button>
            </Stack>

            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 2 }}>
              已选 {selectedCount} 项；选边只记录在当前会话，进入同步队列后才会写盘。
            </Typography>
          </>
        )}
      </Box>
    </Box>
  );
}