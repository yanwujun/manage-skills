import { useRef, useState } from 'react';
import { Alert, Box, FormControlLabel, Stack, Switch, Typography } from '@mui/material';
import { diffSideBySide, type SideBySideRow } from '@manage-skills/core';

export interface DiffSide {
  path: string;
  text: string | null;
  error?: string;
  mtimeMs?: number;
  hash?: string;
}

export interface SideBySideDiffProps {
  left: DiffSide;
  right: DiffSide;
}

const CELL_HEIGHT = 20;

function lineCount(text: string): number {
  return text.replace(/\r\n/g, '\n').split('\n').length;
}

/** 双栏文件对比：LCS 行对齐、行号与差异高亮，默认同步滚动。 */
export function SideBySideDiff({ left, right }: SideBySideDiffProps) {
  const [synced, setSynced] = useState(true);
  const leftRef = useRef<HTMLDivElement>(null);
  const rightRef = useRef<HTMLDivElement>(null);
  const syncing = useRef(false);

  const bothLoaded = left.text !== null && right.text !== null && !left.error && !right.error;
  const rows = bothLoaded ? diffSideBySide(left.text!, right.text!) : null;
  const fallbackRows = !rows ? Math.max(lineCount(left.text ?? ''), lineCount(right.text ?? '')) : 0;

  const syncFrom = (source: HTMLDivElement, target: HTMLDivElement | null): void => {
    if (!synced || syncing.current || !target) return;
    const sourceRange = source.scrollHeight - source.clientHeight;
    const targetRange = target.scrollHeight - target.clientHeight;
    if (sourceRange <= 0 || targetRange <= 0) return;
    syncing.current = true;
    target.scrollTop = (source.scrollTop / sourceRange) * targetRange;
    requestAnimationFrame(() => {
      syncing.current = false;
    });
  };

  const cellBackground = (row: SideBySideRow, side: 'left' | 'right'): string => {
    if (row.kind === 'same') return 'transparent';
    if (side === 'left') {
      return row.kind === 'removed' || row.kind === 'changed'
        ? 'var(--msk-diff-removed-bg)'
        : 'transparent';
    }
    return row.kind === 'added' || row.kind === 'changed'
      ? 'var(--msk-diff-added-bg)'
      : 'transparent';
  };

  const renderPane = (side: DiffSide, sideName: 'left' | 'right') => (
    <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1, overflow: 'hidden' }}>
      <Box sx={{ p: 1, bgcolor: 'action.hover' }}>
        <Typography variant="body2" noWrap title={side.path}>
          {sideName === 'left' ? '左：' : '右：'}
          {side.path}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {side.mtimeMs ? `${new Date(side.mtimeMs).toLocaleString('zh-CN')} · ` : ''}
          {side.hash ? side.hash.slice(0, 12) : ''}
        </Typography>
      </Box>
      {side.error ? (
        <Alert severity="error" sx={{ m: 1 }}>
          {side.error}
        </Alert>
      ) : (
        <Box
          ref={sideName === 'left' ? leftRef : rightRef}
          onScroll={(event) =>
            syncFrom(event.currentTarget, sideName === 'left' ? rightRef.current : leftRef.current)
          }
          sx={{
            height: 480,
            overflow: 'auto',
            fontFamily: 'monospace',
            fontSize: 12,
            lineHeight: `${CELL_HEIGHT}px`,
          }}
        >
          {rows
            ? rows.map((row, index) => {
                const cell = sideName === 'left' ? row.left : row.right;
                return (
                  <LineRow
                    key={index}
                    cell={cell}
                    bg={cellBackground(row, sideName)}
                  />
                );
              })
            : Array.from({ length: fallbackRows }, (_, index) => {
                const lineNo = index + 1;
                const text = (side.text ?? '').replace(/\r\n/g, '\n').split('\n')[lineNo - 1] ?? '';
                return (
                  <LineRow key={index} cell={{ lineNo, text }} bg="transparent" />
                );
              })}
        </Box>
      )}
    </Box>
  );

  return (
    <Stack spacing={1}>
      <FormControlLabel
        control={
          <Switch size="small" checked={synced} onChange={(event) => setSynced(event.target.checked)} />
        }
        label={<Typography variant="body2">同步滚动</Typography>}
      />
      <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1 }}>
        {renderPane(left, 'left')}
        {renderPane(right, 'right')}
      </Box>
    </Stack>
  );
}

function LineRow({ cell, bg }: { cell?: { lineNo: number; text: string }; bg: string }) {
  return (
    <Box sx={{ display: 'flex', height: CELL_HEIGHT, whiteSpace: 'pre', bgcolor: bg }}>
      <Box
        sx={{
          width: 44,
          textAlign: 'right',
          pr: 1,
          color: 'text.secondary',
          flexShrink: 0,
          userSelect: 'none',
        }}
      >
        {cell?.lineNo ?? ''}
      </Box>
      <Box sx={{ whiteSpace: 'pre' }}>{cell ? cell.text || ' ' : ''}</Box>
    </Box>
  );
}