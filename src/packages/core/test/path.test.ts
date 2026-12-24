import { describe, expect, it } from 'vitest';
import {
  assertSafeSkillName,
  isSafeSkillName,
  isSamePath,
  isUnderPath,
  normalizePath,
  resolvePath,
} from '../src/index.js';

describe('路径归一化与包含判断', () => {
  it('解析 Unix 绝对路径中的 . 与 ..', () => {
    expect(resolvePath('/hub/a/../b/./SKILL.md')).toBe('/hub/b/SKILL.md');
    expect(resolvePath('/hub/../../etc/passwd')).toBe('/etc/passwd');
    expect(normalizePath('/hub/a/../b/')).toBe('/hub/b');
  });

  it('解析 Windows 路径中的 . 与 ..', () => {
    expect(resolvePath('C:\\hub\\a\\..\\b\\SKILL.md')).toBe('C:\\hub\\b\\SKILL.md');
    expect(resolvePath('C:\\..\\outside\\x')).toBe('C:\\outside\\x');
    expect(normalizePath('C:\\')).toBe('C:\\');
  });

  it('保留 Windows UNC 前缀与 WSL 共享路径', () => {
    expect(normalizePath('\\\\wsl$\\Ubuntu\\home\\dev\\.claude\\skills')).toBe(
      '\\\\wsl$\\Ubuntu\\home\\dev\\.claude\\skills',
    );
    expect(normalizePath('\\\\wsl$\\Ubuntu\\root\\.hermes\\skills\\')).toBe(
      '\\\\wsl$\\Ubuntu\\root\\.hermes\\skills',
    );
    expect(normalizePath('\\\\server\\share\\a\\..\\b')).toBe('\\\\server\\share\\b');
  });

  it('相对路径保留无法消去的 ..', () => {
    expect(resolvePath('a/../../b')).toBe('../b');
    expect(resolvePath('./a/b')).toBe('a/b');
  });

  it('isUnderPath 拦截 .. 越界并支持 Windows 大小写', () => {
    expect(isUnderPath('/allowed/skills/../../etc/passwd', '/allowed/skills')).toBe(false);
    expect(isUnderPath('/allowed/skills/./alpha/SKILL.md', '/allowed/skills')).toBe(true);
    expect(isUnderPath('/allowed/skills', '/allowed/skills')).toBe(true);
    expect(isUnderPath('c:\\Users\\A\\Skills\\alpha', 'C:\\users\\a\\skills')).toBe(true);
    expect(isUnderPath('C:\\Users\\A\\Skills2\\alpha', 'C:\\users\\a\\skills')).toBe(false);
  });

  it('isSamePath 解析 .. 后比较', () => {
    expect(isSamePath('/hub/a/../alpha', '/hub/alpha')).toBe(true);
    expect(isSamePath('C:\\hub\\alpha', 'c:\\HUB\\ALPHA')).toBe(true);
  });
});

describe('技能名安全校验', () => {
  it('接受单段合法名称', () => {
    expect(isSafeSkillName('pdf-helper')).toBe(true);
    expect(isSafeSkillName('中文技能_v1.2')).toBe(true);
    expect(() => assertSafeSkillName('pdf-helper')).not.toThrow();
  });

  it('拒绝 ..、路径分隔符、冒号、控制字符与空白包裹', () => {
    for (const name of ['', '.', '..', '../escape', 'a/b', 'a\\b', 'C:evil', 'a\u0000b', 'a\nb', ' pad', 'pad ']) {
      expect(isSafeSkillName(name)).toBe(false);
      expect(() => assertSafeSkillName(name)).toThrow('非法技能名');
    }
  });
});
