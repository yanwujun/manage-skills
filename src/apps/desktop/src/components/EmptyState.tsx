import { Box, Paper, Stack, Typography } from '@mui/material';
import type { ReactNode } from 'react';

export interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  /** 嵌在已有卡片内时去掉外框与额外留白。 */
  plain?: boolean;
}

/** 统一空状态：图标 + 一句结论 + 补充说明 + 下一步动作。 */
export function EmptyState({ icon, title, description, action, plain = false }: EmptyStateProps) {
  const content = (
    <Box sx={{ py: plain ? 3 : 6, px: 3, textAlign: 'center' }}>
      {icon && (
        <Box sx={{ color: 'text.disabled', mb: 1, '& svg': { fontSize: 40 } }}>{icon}</Box>
      )}
      <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
        {title}
      </Typography>
      {description && (
        <Typography
          variant="body2"
          color="text.secondary"
          sx={{ mt: 0.75, maxWidth: 560, mx: 'auto', lineHeight: 1.7 }}
        >
          {description}
        </Typography>
      )}
      {action && (
        <Stack
          direction="row"
          spacing={1}
          justifyContent="center"
          sx={{ mt: 2, flexWrap: 'wrap', rowGap: 1 }}
        >
          {action}
        </Stack>
      )}
    </Box>
  );

  return plain ? content : <Paper variant="outlined">{content}</Paper>;
}