import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Divider,
  Drawer,
  Stack,
  Typography,
} from '@mui/material';
import type { ReadOnlyResource } from '@manage-skills/core';
import { readTextForDisplay } from '../../api/fs';
import { formatSize, formatTime } from './resource-format';

export interface ResourceDetailDrawerProps {
  item: ReadOnlyResource | null;
  open: boolean;
  onClose: () => void;
}

/** 只读资源详情：等宽原文展示配置/指令文件，可从列表点击打开。 */
export function ResourceDetailDrawer({ item, open, onClose }: ResourceDetailDrawerProps) {
  const [content, setContent] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !item) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    setContent('');
    void readTextForDisplay(item.path)
      .then((text) => {
        if (!cancelled) setContent(text);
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
  }, [open, item]);

  return (
    <Drawer
      anchor="right"
      open={open}
      onClose={onClose}
      slotProps={{ paper: { sx: { width: 560, maxWidth: '100vw' } } }}
    >
      {item && (
        <Box sx={{ p: 2, display: 'flex', flexDirection: 'column', height: '100%' }}>
          <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between">
            <Typography variant="h6" sx={{ wordBreak: 'break-word' }}>
              {item.name}
            </Typography>
            <Button size="small" onClick={onClose}>
              关闭
            </Button>
          </Stack>

          <Stack direction="row" spacing={0.5} sx={{ mt: 1, flexWrap: 'wrap', gap: 0.5 }}>
            <Chip size="small" variant="outlined" label={item.agent} />
          </Stack>

          <Typography
            variant="caption"
            color="text.secondary"
            sx={{ display: 'block', mt: 1, wordBreak: 'break-all' }}
          >
            {item.path}
          </Typography>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
            {formatSize(item.size)} · {formatTime(item.mtimeMs)}
          </Typography>

          <Divider sx={{ my: 1.5 }} />

          {loading && (
            <Stack direction="row" spacing={1} alignItems="center">
              <CircularProgress size={18} />
              <Typography variant="body2" color="text.secondary">
                正在读取文件…
              </Typography>
            </Stack>
          )}
          {error && <Alert severity="error">无法读取文件：{error}</Alert>}
          {!loading && !error && (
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
              {content}
            </Box>
          )}

          <Typography variant="caption" color="text.secondary" sx={{ mt: 1 }}>
            只读查看，不提供编辑或同步操作。
          </Typography>
        </Box>
      )}
    </Drawer>
  );
}