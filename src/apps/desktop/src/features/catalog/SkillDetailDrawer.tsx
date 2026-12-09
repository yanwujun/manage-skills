import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Divider,
  Drawer,
  IconButton,
  Snackbar,
  Stack,
  Typography,
} from '@mui/material';
import { effectiveTags, translationFor, type SkillRecord } from '@manage-skills/core';
import CloseOutlined from '@mui/icons-material/CloseOutlined';
import ContentCopyOutlined from '@mui/icons-material/ContentCopyOutlined';
import FolderOpenOutlined from '@mui/icons-material/FolderOpenOutlined';
import HistoryOutlined from '@mui/icons-material/HistoryOutlined';
import { readTextForDisplay, revealInFolder } from '../../api/fs';
import { formatFullDateTime } from '../../lib/format';
import { useDataStore } from '../../store';
import { HistoryDrawer } from '../history/HistoryDrawer';
import { formatSize } from './resource-format';

export interface SkillDetailDrawerProps {
  record: SkillRecord | null;
  open: boolean;
  onClose: () => void;
  /** 跨根对比时标注来源侧（如「仅左侧」）。 */
  sideLabel?: string;
}

/** 只读技能详情：等宽原文展示 SKILL.md，可从列表点击打开。 */
export function SkillDetailDrawer({ record, open, onClose, sideLabel }: SkillDetailDrawerProps) {
  const [content, setContent] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [note, setNote] = useState('');
  const translations = useDataStore((state) => state.translations);

  useEffect(() => {
    if (!open || !record) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    setContent('');
    void readTextForDisplay(record.path)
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
  }, [open, record]);

  const translation = record ? translationFor(translations, record) : undefined;
  const originalName = record ? (record.frontmatter.name ?? record.relativePath) : '';
  const name = translation?.nameZh ?? originalName;

  const copyText = async (text: string, label: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      setNote(`${label}已复制`);
    } catch (err) {
      setNote(err instanceof Error ? err.message : String(err));
    }
  };

  const reveal = async (): Promise<void> => {
    if (!record) return;
    try {
      await revealInFolder(record.path);
    } catch (err) {
      setNote(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <Drawer
      anchor="right"
      open={open}
      onClose={() => {
        setHistoryOpen(false);
        onClose();
      }}
      slotProps={{ paper: { sx: { width: 560, maxWidth: '100vw' } } }}
    >
      {record && (
        <Box sx={{ p: 2, display: 'flex', flexDirection: 'column', height: '100%' }}>
          <Stack direction="row" spacing={1} alignItems="flex-start" justifyContent="space-between">
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="h6" sx={{ wordBreak: 'break-word' }}>
                {name}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {formatSize(record.size)} · 修改于 {formatFullDateTime(record.mtimeMs)}
              </Typography>
            </Box>
            <IconButton size="small" aria-label="关闭详情" onClick={onClose}>
              <CloseOutlined fontSize="small" />
            </IconButton>
          </Stack>

          <Stack direction="row" spacing={0.5} sx={{ mt: 1, flexWrap: 'wrap', gap: 0.5 }}>
            <Chip size="small" variant="outlined" label={record.agent} />
            {sideLabel && <Chip size="small" color="info" label={sideLabel} />}
            {record.status === 'invalid' && <Chip size="small" color="error" label="invalid" />}
            {record.stale && <Chip size="small" label="stale" />}
            {record.unreviewed && <Chip size="small" color="warning" label="unreviewed" />}
            {record.link === 'symlink' && <Chip size="small" color="info" label="symlink" />}
            {record.category && (
              <Chip size="small" color="secondary" variant="outlined" label={record.category.value} />
            )}
            {effectiveTags(record).map((tag) => (
              <Chip key={tag} size="small" variant="outlined" label={tag} />
            ))}
          </Stack>

          <Typography
            variant="caption"
            color="text.secondary"
            sx={{ display: 'block', mt: 1, wordBreak: 'break-all' }}
          >
            {record.path}
          </Typography>

          {translation?.nameZh && translation.nameZh !== originalName && (
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
              原名：{originalName}
            </Typography>
          )}
          {translation?.descriptionZh && (
            <Typography variant="body2" sx={{ mt: 1 }}>
              {translation.descriptionZh}
            </Typography>
          )}

          <Stack direction="row" spacing={1} sx={{ mt: 1, flexWrap: 'wrap', gap: 1 }}>
            <Button
              size="small"
              variant="outlined"
              startIcon={<HistoryOutlined />}
              onClick={() => setHistoryOpen(true)}
            >
              版本历史
            </Button>
            <Button
              size="small"
              variant="outlined"
              startIcon={<FolderOpenOutlined />}
              onClick={() => void reveal()}
            >
              打开所在文件夹
            </Button>
            <Button
              size="small"
              variant="outlined"
              startIcon={<ContentCopyOutlined />}
              onClick={() => record && void copyText(record.path, '路径')}
            >
              复制路径
            </Button>
            <Button
              size="small"
              variant="outlined"
              startIcon={<ContentCopyOutlined />}
              disabled={loading || !content}
              onClick={() => void copyText(content, '全文')}
            >
              复制全文
            </Button>
          </Stack>

          <Divider sx={{ my: 1.5 }} />

          {loading && (
            <Stack direction="row" spacing={1} alignItems="center">
              <CircularProgress size={18} />
              <Typography variant="body2" color="text.secondary">
                正在读取技能文件…
              </Typography>
            </Stack>
          )}
          {error && <Alert severity="error">无法读取技能文件：{error}</Alert>}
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
      <HistoryDrawer record={record} open={historyOpen} onClose={() => setHistoryOpen(false)} />
      <Snackbar
        open={Boolean(note)}
        autoHideDuration={3000}
        onClose={() => setNote('')}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert severity="info" variant="filled" onClose={() => setNote('')}>
          {note}
        </Alert>
      </Snackbar>
    </Drawer>
  );
}