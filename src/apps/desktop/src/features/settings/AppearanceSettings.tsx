import { Stack, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { useAppTheme } from '../../theme/ThemeProvider';
import type { ThemePreference } from '../../theme/mode';

const OPTIONS: Array<{ value: ThemePreference; label: string }> = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
];

/** 设置页「外观」：三档主题偏好，立即生效并持久化到 localStorage。 */
export function AppearanceSettings() {
  const { preference, resolved, setPreference } = useAppTheme();

  return (
    <Stack spacing={1.5}>
      <ToggleButtonGroup
        size="small"
        exclusive
        value={preference}
        onChange={(_, next: ThemePreference | null) => {
          if (next) setPreference(next);
        }}
        aria-label="主题模式"
      >
        {OPTIONS.map((option) => (
          <ToggleButton key={option.value} value={option.value} sx={{ px: 2 }}>
            {option.label}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
      <Typography variant="body2" color="text.secondary">
        当前生效：{resolved === 'dark' ? '深色' : '浅色'}
        {preference === 'system' ? '（跟随系统）' : ''}
      </Typography>
    </Stack>
  );
}