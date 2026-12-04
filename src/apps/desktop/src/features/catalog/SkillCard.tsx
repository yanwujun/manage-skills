import { Button, Chip, Paper, Stack, Typography } from '@mui/material';
import { effectiveTags, translationFor, type SkillRecord } from '@manage-skills/core';
import { useDataStore } from '../../store';

export interface SkillCardProps {
  record: SkillRecord;
  selected: boolean;
  onSelect: () => void;
  onPromote?: () => void;
}

export function SkillCard({ record, selected, onSelect, onPromote }: SkillCardProps) {
  const translations = useDataStore((state) => state.translations);
  const translation = translationFor(translations, record);
  const name = translation?.nameZh ?? record.frontmatter.name ?? record.relativePath;
  const description = translation?.descriptionZh ?? record.frontmatter.description ?? '—';
  const tags = effectiveTags(record);

  return (
    <Paper
      variant="outlined"
      onClick={onSelect}
      role="button"
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onSelect();
        }
      }}
      sx={{
        p: 1.5,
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
      <Stack direction="row" spacing={1} alignItems="center" sx={{ flexWrap: 'wrap' }}>
        <Typography variant="subtitle2">{name}</Typography>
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
        {record.stale && <Chip size="small" label="stale" />}
        {record.unreviewed && <Chip size="small" color="warning" label="unreviewed" />}
        {record.origin === 'source' && (
          <Chip size="small" color="info" variant="outlined" label={record.sourceLabel ?? record.sourceId ?? 'source'} />
        )}
        {onPromote && (
          <Button
            size="small"
            variant="outlined"
            onClick={(event) => {
              event.stopPropagation();
              onPromote();
            }}
          >
            提升到 hub
          </Button>
        )}
        {record.link === 'symlink' && <Chip size="small" color="info" label="symlink" />}
        {record.frontmatter.category && (
          <Chip size="small" color="secondary" variant="outlined" label={record.frontmatter.category} />
        )}
      </Stack>

      <Typography
        variant="body2"
        color="text.secondary"
        noWrap
        sx={{ mt: 0.5 }}
        title={translation?.descriptionZh ? record.frontmatter.description : undefined}
      >
        {description}
      </Typography>

      <Stack direction="row" spacing={0.5} sx={{ mt: 0.75, flexWrap: 'wrap', gap: 0.5 }}>
        <Chip size="small" variant="outlined" label={record.origin === 'source' ? 'source' : record.agent} />
        <Chip size="small" variant="outlined" label={record.link === 'symlink' ? 'symlink' : 'copy'} />
        {tags.map((tag) => (
          <Chip key={tag} size="small" variant="outlined" label={tag} />
        ))}
      </Stack>

      <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block', mt: 0.5 }}>
        {record.path}
      </Typography>
    </Paper>
  );
}