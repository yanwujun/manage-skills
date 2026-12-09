import { Box, Stack, Typography } from '@mui/material';
import type { ReactNode } from 'react';

export interface PageHeaderProps {
  title: string;
  subtitle?: string;
  /** 副标题的悬浮提示，通常放完整时间。 */
  subtitleTitle?: string;
  actions?: ReactNode;
}

/** 页面统一页头：标题、副标题与右侧动作区。 */
export function PageHeader({ title, subtitle, subtitleTitle, actions }: PageHeaderProps) {
  return (
    <Stack
      direction="row"
      alignItems="flex-start"
      spacing={2}
      sx={{ mb: 2, flexWrap: 'wrap', rowGap: 1 }}
    >
      <Box sx={{ flex: 1, minWidth: 180 }}>
        <Typography variant="h5" sx={{ fontWeight: 650, lineHeight: 1.25 }}>
          {title}
        </Typography>
        {subtitle && (
          <Typography variant="caption" color="text.secondary" title={subtitleTitle}>
            {subtitle}
          </Typography>
        )}
      </Box>
      {actions && (
        <Stack
          direction="row"
          spacing={1}
          alignItems="center"
          sx={{ flexWrap: 'wrap', justifyContent: 'flex-end', rowGap: 1 }}
        >
          {actions}
        </Stack>
      )}
    </Stack>
  );
}