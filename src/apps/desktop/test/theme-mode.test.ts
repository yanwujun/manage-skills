import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  THEME_STORAGE_KEY,
  parseThemePreference,
  resolveTheme,
} from '../src/theme/mode';

describe('主题偏好', () => {
  it('只接受 light / dark，其余值回落到跟随系统', () => {
    expect(parseThemePreference('light')).toBe('light');
    expect(parseThemePreference('dark')).toBe('dark');
    expect(parseThemePreference('system')).toBe('system');
    expect(parseThemePreference(null)).toBe('system');
    expect(parseThemePreference('DARK')).toBe('system');
  });

  it('跟随系统时按系统偏好解析，手动选择时以手动为准', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });

  it('启动脚本与运行时使用同一个存储键', () => {
    const boot = readFileSync(new URL('../public/theme-boot.js', import.meta.url), 'utf8');
    expect(boot).toContain(`'${THEME_STORAGE_KEY}'`);
  });
});