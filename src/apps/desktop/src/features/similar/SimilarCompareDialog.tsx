import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableRow,
  Typography,
} from '@mui/material';
import { effectiveTags, type SkillRecord } from '@manage-skills/core';
import { readTextForDisplay } from '../../api/fs';
import { SideBySideDiff, type DiffSide } from '../compare/SideBySideDiff';

export interface SimilarCompareDialogProps {
  left: SkillRecord | null;
  right: SkillRecord | null;
  /** 左侧技能是否已在同步队列 */
  leftQueued: boolean;
  rightQueued: boolean;
  onClose: () => void;
  onKeep: (record: SkillRecord) => void;
  onIgnore: (a: string, b: string) => void;
}

function versionOf(record: SkillRecord): string {
  return record.frontmatter.version ?? '—';
}

function nameOf(record: SkillRecord): string {
  return record.frontmatter.name ?? record.relativePath;
}

/** 相似技能的并排对比：元信息对照 + 双栏正文差异。 */
export function SimilarCompareDialog({
  left,
  right,
  leftQueued,
  rightQueued,
  onClose,
  onKeep,
  onIgnore,
}: SimilarCompareDialogProps) {
  const [leftText, setLeftText] = useState<string | null>(null);
  const [rightText, setRightText] = useState<string | null>(null);
  const [leftError, setLeftError] = useState('');
  const [rightError, setRightError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!left || !right) return;
    let cancelled = false;
    setLoading(true);
    setLeftText(null);
    setRightText(null);
    setLeftError('');
    setRightError('');

    void readTextForDisplay(left.path)
      .then((text) => {
        if (!cancelled) setLeftText(text);
      })
      .catch((error: unknown) => {
        if (!cancelled) setLeftError(error instanceof Error ? error.message : String(error));
      });

    void readTextForDisplay(right.path)
      .then((text) => {
        if (!cancelled) setRightText(text);
      })
      .catch((error: unknown) => {
        if (!cancelled) setRightError(error instanceof Error ? error.message : String(error));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [left, right]);

  const open = Boolean(left && right);

  const side = (record: SkillRecord, text: string | null, error: string): DiffSide => ({
    path: record.path,
    text: error ? null : text,
    ...(error ? { error } : {}),
    mtimeMs: record.mtimeMs,
    hash: record.hash,
  });

  const rows: Array<{ label: string; left: string; right: string }> =
    left && right
      ? [
          { label: '名称', left: nameOf(left), right: nameOf(right) },
          { label: '来源', left: left.agent, right: right.agent },
          { label: '路径', left: left.path, right: right.path },
          { label: '版本', left: versionOf(left), right: versionOf(right) },
          {
            label: '标签',
            left: effectiveTags(left).join('、') || '—',
            right: effectiveTags(right).join('、') || '—',
          },
          {
            label: '描述',
            left: left.frontmatter.description ?? '—',
            right: right.frontmatter.description ?? '—',
          },
          { label: '内容 Hash', left: left.hash.slice(0, 16), right: right.hash.slice(0, 16) },
        ]
      : [];

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xl" fullWidth>
      {left && right && (
        <>
          <DialogTitle>
            对比：{nameOf(left)}（{left.agent}） ↔ {nameOf(right)}（{right.agent}）
          </DialogTitle>
          <DialogContent dividers>
            <Stack spacing={2}>
              <Table size="small">
                <TableBody>
                  {rows.map((row) => (
                    <TableRow key={row.label}>
                      <TableCell sx={{ width: 96, color: 'text.secondary', verticalAlign: 'top' }}>
                        {row.label}
                      </TableCell>
                      <TableCell sx={{ verticalAlign: 'top', wordBreak: 'break-word' }}>
                        {row.left}
                      </TableCell>
                      <TableCell sx={{ verticalAlign: 'top', wordBreak: 'break-word' }}>
                        {row.right}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>

              {left.hash === right.hash && (
                <Alert severity="info">两份内容完全相同（hash 一致），下方差异为空。</Alert>
              )}

              {loading ? (
                <Alert severity="info">正在读取两份 SKILL.md…</Alert>
              ) : (
                <Box>
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
                    正文差异（左：{nameOf(left)} · 右：{nameOf(right)}）
                  </Typography>
                  <SideBySideDiff
                    left={side(left, leftText, leftError)}
                    right={side(right, rightText, rightError)}
                  />
                </Box>
              )}
            </Stack>
          </DialogContent>
          <DialogActions sx={{ flexWrap: 'wrap', gap: 1 }}>
            <Button color="inherit" onClick={() => onIgnore(left.path, right.path)}>
              标记不是重复
            </Button>
            <Button
              variant={leftQueued ? 'contained' : 'outlined'}
              onClick={() => onKeep(left)}
            >
              {leftQueued ? '左侧已在队列' : '保留左侧并加入队列'}
            </Button>
            <Button
              variant={rightQueued ? 'contained' : 'outlined'}
              onClick={() => onKeep(right)}
            >
              {rightQueued ? '右侧已在队列' : '保留右侧并加入队列'}
            </Button>
            <Button onClick={onClose}>关闭</Button>
          </DialogActions>
        </>
      )}
    </Dialog>
  );
}