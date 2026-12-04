import { createTheme, type Theme } from '@mui/material/styles';
import type { ResolvedTheme } from './mode';

interface ThemeTokens {
  canvas: string;
  surface: string;
  borderDefault: string;
  textPrimary: string;
  textSecondary: string;
  primary: string;
  ok: string;
  warn: string;
  error: string;
  info: string;
}

const LIGHT: ThemeTokens = {
  canvas: '#ffffff',
  surface: '#f8f9fa',
  borderDefault: '#d0d7de',
  textPrimary: '#1f2328',
  textSecondary: '#59636e',
  primary: '#0969da',
  ok: '#1a7f37',
  warn: '#9a6700',
  error: '#cf222e',
  info: '#0969da',
};

const DARK: ThemeTokens = {
  canvas: '#0d1117',
  surface: '#161b22',
  borderDefault: '#30363d',
  textPrimary: '#e6edf3',
  textSecondary: '#9ba7b4',
  primary: '#2f81f7',
  ok: '#3fb950',
  warn: '#d29922',
  error: '#f85149',
  info: '#58a6ff',
};

export function createAppTheme(mode: ResolvedTheme): Theme {
  const tokens = mode === 'dark' ? DARK : LIGHT;
  return createTheme({
    palette: {
      mode,
      primary: { main: tokens.primary },
      success: { main: tokens.ok },
      warning: { main: tokens.warn },
      error: { main: tokens.error },
      info: { main: tokens.info },
      background: { default: tokens.canvas, paper: tokens.surface },
      text: { primary: tokens.textPrimary, secondary: tokens.textSecondary },
      divider: tokens.borderDefault,
    },
    shape: { borderRadius: 8 },
    typography: {
      fontFamily: 'system-ui, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
    },
    components: {
      MuiButton: { defaultProps: { disableElevation: true } },
      MuiPaper: {
        styleOverrides: {
          outlined: { borderColor: tokens.borderDefault },
        },
      },
      MuiChip: {
        styleOverrides: {
          root: { fontWeight: 500 },
        },
      },
    },
  });
}