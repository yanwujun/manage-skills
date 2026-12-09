import { useState } from 'react';
import {
  Box,
  Chip,
  Divider,
  IconButton,
  Menu,
  MenuItem,
  Paper,
  Stack,
  Typography,
} from '@mui/material';
import MoreVertOutlined from '@mui/icons-material/MoreVertOutlined';
import { effectiveTags, translationFor, type SkillRecord } from '@manage-skills/core';
import { revealInFolder } from '../../api/fs';
import { formatFullDateTime, formatShortDateTime } from '../../lib/format';
import { useDataStore } from '../../store';

export interface SkillCardProps {
  record: SkillRecord;
  selected: boolean;
  /** keep = 冲突中选中的保留方；archive = 待归档的改名副本。 */
  queued?: 'keep' | 'archive' | null;
  canPromote?: boolean;
  onSelect: () => void;
  onPromote?: () => void;
  onNotify?: (text: string, severity?: 'success' | 'error') => void;
}

const TAG_LIMIT = 3;

/** 技能卡片：两行结构 + 元信息与更多操作；路径与长描述交给详情抽屉。 */
export function SkillCard({
  record,
  selected,
  queued = null,
  canPromote = false,
  onSelect,
  onPromote,
  onNotify,
}: SkillCardProps) {
  const translations = useDataStore((state) => state.translations);
  const translation = translationFor(translations, record);
  const name = translation?.nameZh ?? record.frontmatter.name ?? record.relativePath;
  const description = translation?.descriptionZh ?? record.frontmatter.description ?? '—';
  const tags = effectiveTags(record);
  const visibleTags = tags.slice(0, TAG_LIMIT);
  const hiddenTagCount = tags.length - visibleTags.length;
  const version = record.frontmatter.version;
  const sourceLabel =
    record.origin === 'source'
      ? record.sourceLabel ?? record.sourceId ?? 'source'
      : record.agent;

  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);

  const notify = (text: string, severity: 'success' | 'error' = 'success'): void => {
    onNotify?.(text, severity);
  };

  const copyPath = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(record.path);
      notify('路径已复制');
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  const reveal = async (): Promise<void> => {
    try {
      await revealInFolder(record.path);
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  const closeMenu = (): void => setMenuAnchor(null);

  return (
    <Paper
      variant="outlined"
      onClick={onSelect}
      role="button"
      tabIndex={0}
      title={record.path}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onSelect();
        }
      }}
      sx={{
        px: 1.5,
        py: 1.25,
        cursor: 'pointer',
        borderColor: selected ? 'primary.main' : 'var(--msk-border-default)',
        boxShadow: selected ? '0 0 0 1px var(--msk-status-info)' : 'none',
        transition: 'border-color 0.15s, background-color 0.15s',
        '&:hover': {
          borderColor: 'var(--msk-border-strong)',
          bgcolor: 'action.hover',
        },
        '&:focus-visible': {
          outline: '2px solid',
          outlineColor: 'primary.main',
          outlineOffset: 1,
        },
      }}
    >
      <Stack direction="row" spacing={1} alignItems="center" sx={{ minWidth: 0 }}>
        <Typography variant="subtitle2" noWrap sx={{ fontWeight: 600, minWidth: 0 }}>
          {name}
        </Typography>
        {translation?.descriptionZh && (
          <Chip
            size="small"
            variant="outlined"
            color="success"
            label="中"
            title={record.frontmatter.description ?? ''}
          />
        )}
        {record.status === 'invalid' && <Chip size="small" color="error" label="invalid" />}
        {record.stale && <Chip size="small" color="warning" variant="outlined" label="stale" />}
        {record.unreviewed && <Chip size="small" color="warning" label="unreviewed" />}
        {queued === 'keep' && <Chip size="small" color="success" variant="outlined" label="已入队" />}
        {queued === 'archive' && <Chip size="small" color="warning" variant="outlined" label="待归档" />}
        <Box sx={{ flex: 1 }} />
        <IconButton
          size="small"
          aria-label="更多操作"
          onClick={(event) => {
            event.stopPropagation();
            setMenuAnchor(event.currentTarget);
          }}
          sx={{ ml: 0.5 }}
        >
          <MoreVertOutlined fontSize="small" />
        </IconButton>
        <Menu
          anchorEl={menuAnchor}
          open={Boolean(menuAnchor)}
          onClose={closeMenu}
          onClick={(event) => event.stopPropagation()}
        >
          <MenuItem
            onClick={() => {
              closeMenu();
              onSelect();
            }}
          >
            查看详情
          </MenuItem>
          <MenuItem onClick={() => void copyPath()}>复制路径</MenuItem>
          <MenuItem onClick={() => void reveal()}>打开所在文件夹</MenuItem>
          {canPromote && onPromote && <Divider />}
          {canPromote && onPromote && (
            <MenuItem
              onClick={() => {
                closeMenu();
                onPromote();
              }}
            >
              提升到 hub
            </MenuItem>
          )}
        </Menu>
      </Stack>

      <Typography
        variant="body2"
        color="text.secondary"
        title={description}
        sx={{
          mt: 0.5,
          display: '-webkit-box',
          WebkitLineClamp: 2,
          WebkitBoxOrient: 'vertical',
          overflow: 'hidden',
          lineHeight: 1.5,
        }}
      >
        {description}
      </Typography>

      <Stack
        direction="row"
        spacing={0.75}
        alignItems="center"
        sx={{ mt: 0.75, flexWrap: 'wrap', gap: 0.75 }}
      >
        <Chip
          size="small"
          variant="outlined"
          color={record.origin === 'source' ? 'info' : 'default'}
          label={record.origin === 'source' ? `源 · ${sourceLabel}` : sourceLabel}
        />
        {version && <Chip size="small" variant="outlined" label={`v${version}`} />}
        <Typography
          variant="caption"
          color="text.secondary"
          title={formatFullDateTime(record.mtimeMs)}
        >
          {formatShortDateTime(record.mtimeMs)}
        </Typography>
        {visibleTags.map((tag) => (
          <Chip key={tag} size="small" variant="outlined" label={tag} />
        ))}
        {hiddenTagCount > 0 && <Chip size="small" variant="outlined" label={`+${hiddenTagCount}`} />}
      </Stack>
    </Paper>
  );
}