import { Button, Chip, Paper, Stack, Typography } from '@mui/material';
import { effectiveTags, translationFor, type SkillRecord } from '@manage-skills/core';
import { useDataStore } from '../../store';

export interface SkillCardProps {
  record: SkillRecord;
  selected: boolean;
  onSelect: () => void;
  onPromote?: () => void;
}

const TAG_LIMIT = 3;

/** 技能卡片：名称/描述/来源/状态优先，次要标签与路径收起（路径见悬浮提示与详情）。 */
export function SkillCard({ record, selected, onSelect, onPromote }: SkillCardProps) {
  const translations = useDataStore((state) => state.translations);
  const translation = translationFor(translations, record);
  const name = translation?.nameZh ?? record.frontmatter.name ?? record.relativePath;
  const description = translation?.descriptionZh ?? record.frontmatter.description ?? '—';
  const tags = effectiveTags(record);
  const visibleTags = tags.slice(0, TAG_LIMIT);
  const hiddenTagCount = tags.length - visibleTags.length;
  const sourceLabel =
    record.origin === 'source'
      ? record.sourceLabel ?? record.sourceId ?? 'source'
      : record.agent;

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
      }}
    >
      <Stack direction="row" spacing={1} alignItems="center" sx={{ flexWrap: 'wrap', rowGap: 0.5 }}>
        <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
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
        {onPromote && (
          <Button
            size="small"
            variant="text"
            onClick={(event) => {
              event.stopPropagation();
              onPromote();
            }}
            sx={{ ml: 'auto', minWidth: 0 }}
          >
            提升到 hub
          </Button>
        )}
      </Stack>

      <Typography variant="body2" color="text.secondary" noWrap sx={{ mt: 0.5 }} title={description}>
        {description}
      </Typography>

      <Stack direction="row" spacing={0.5} sx={{ mt: 0.75, flexWrap: 'wrap', gap: 0.5 }}>
        <Chip
          size="small"
          variant="outlined"
          color={record.origin === 'source' ? 'info' : 'default'}
          label={record.origin === 'source' ? `源 · ${sourceLabel}` : sourceLabel}
        />
        {visibleTags.map((tag) => (
          <Chip key={tag} size="small" variant="outlined" label={tag} />
        ))}
        {hiddenTagCount > 0 && (
          <Chip size="small" variant="outlined" label={`+${hiddenTagCount}`} />
        )}
      </Stack>
    </Paper>
  );
}