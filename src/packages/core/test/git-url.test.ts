import { describe, expect, it } from 'vitest';
import { isSafeGitRevision, isValidGitUrl } from '../src/index.js';

describe('isValidGitUrl', () => {
  it('接受受支持协议与严格 scp 形式', () => {
    const valid = [
      'https://github.com/you/skills.git',
      'http://192.168.1.10/repo.git',
      'ssh://git@github.com:22/you/skills.git',
      'git://github.com/you/skills.git',
      'git@github.com:you/skills.git',
      'git@host:/srv/git/repo.git',
    ];
    for (const url of valid) {
      expect(isValidGitUrl(url), url).toBe(true);
      expect(isValidGitUrl(url, { allowFile: true }), url).toBe(true);
    }
  });

  it('file:// 默认允许，allowFile:false 时拒绝', () => {
    expect(isValidGitUrl('file:///tmp/repo')).toBe(true);
    expect(isValidGitUrl('file:///C:/Users/dev/repo')).toBe(true);
    expect(isValidGitUrl('file:///tmp/repo', { allowFile: true })).toBe(true);
    expect(isValidGitUrl('file:///tmp/repo', { allowFile: false })).toBe(false);
    expect(isValidGitUrl('file:///C:/secret-repo', { allowFile: false })).toBe(false);
    expect(isValidGitUrl('file://')).toBe(false);
    expect(isValidGitUrl('file:///')).toBe(false);
  });

  it('拒绝选项注入、未知协议与畸形地址', () => {
    const invalid = [
      '',
      '   ',
      '--upload-pack=x',
      '-uhttps://github.com/a/b.git',
      'https://github.com/a b.git',
      'https://github.com/a\tb.git',
      'https://github.com/a\nb.git',
      'https://github.com/a\u0000b.git',
      'https://github.com/a\\b.git',
      'ext::sh -c id',
      'foo://host/x',
      'git+https://github.com/a/b.git',
      'https://',
      'https:///path',
      'https://-evil.com/a/b.git',
      'ssh://-host/path',
      'git@',
      'git@host',
      'git@host:',
      'git@-host:path',
      'https://github.com/a b',
    ];
    for (const url of invalid) {
      expect(isValidGitUrl(url), url).toBe(false);
      expect(isValidGitUrl(url, { allowFile: false }), url).toBe(false);
    }
  });

  it('拒绝非字符串与超长地址', () => {
    expect(isValidGitUrl(undefined as unknown as string)).toBe(false);
    expect(isValidGitUrl(123 as unknown as string)).toBe(false);
    expect(isValidGitUrl(`https://host/${'a'.repeat(2100)}`)).toBe(false);
  });
});

describe('isSafeGitRevision', () => {
  it('接受常见 revision', () => {
    const valid = [
      'HEAD',
      'HEAD~1',
      'origin/main',
      '0123456789abcdef0123456789abcdef01234567',
      'v1.0.0^',
      'main~2^2',
      'refs/heads/main',
    ];
    for (const rev of valid) {
      expect(isSafeGitRevision(rev), rev).toBe(true);
    }
  });

  it('拒绝危险或非法 revision', () => {
    const invalid = [
      '',
      '-p',
      '--output=/tmp/x',
      'HEAD 1',
      'HEAD\nX',
      'HEAD;id',
      'HEAD$(id)',
      'HEAD`id`',
      'a b',
      'a'.repeat(129),
      'HEAD\\x',
      'HEAD:path',
    ];
    for (const rev of invalid) {
      expect(isSafeGitRevision(rev), JSON.stringify(rev)).toBe(false);
    }
    expect(isSafeGitRevision(undefined as unknown as string)).toBe(false);
  });
});
