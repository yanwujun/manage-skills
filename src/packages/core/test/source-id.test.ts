import { describe, expect, it } from 'vitest';
import { normalizeSourceUrl, sourceIdFor } from '../src/index.js';

describe('源仓库 URL 归一化', () => {
  it('去掉尾部斜杠与 .git 后缀并统一小写', () => {
    expect(normalizeSourceUrl(' https://GitHub.com/Anthropic/Skills.git/ ')).toBe(
      'https://github.com/anthropic/skills',
    );
    expect(normalizeSourceUrl('git@GitHub.com:Anthropic/Skills.GIT')).toBe(
      'git@github.com:anthropic/skills',
    );
  });
});

describe('source-id 生成', () => {
  it('同一 URL 的不同写法得到同一 id', () => {
    const a = sourceIdFor('https://github.com/anthropic/skills.git');
    const b = sourceIdFor('https://GitHub.com/Anthropic/Skills/');
    expect(a).toBe(b);
    expect(a).toMatch(/^skills-[0-9a-f]{8}$/);
  });

  it('不同 URL 得到不同 id', () => {
    expect(sourceIdFor('https://github.com/a/skills.git')).not.toBe(
      sourceIdFor('https://github.com/b/skills.git'),
    );
  });

  it('显式 id 被规整为安全目录名', () => {
    expect(sourceIdFor('https://github.com/a/skills.git', ' my repo ')).toBe('my-repo');
    expect(sourceIdFor('https://github.com/a/skills.git', '***')).toMatch(/^skills-[0-9a-f]{8}$/);
  });

  it('scp 形式可生成可读 slug', () => {
    expect(sourceIdFor('git@github.com:me/awesome-skills.git')).toMatch(/^awesome-skills-[0-9a-f]{8}$/);
  });

  it('拒绝点号目录与空显式 id 并回退到 URL 派生', () => {
    const url = 'https://github.com/a/skills.git';
    for (const bad of ['.', '..', '...', '....', '   ', '***']) {
      expect(sourceIdFor(url, bad)).toMatch(/^skills-[0-9a-f]{8}$/);
    }
  });

  it('普通显式 id 与规整后的显式 id 保持可用且不含路径段', () => {
    expect(sourceIdFor('https://github.com/a/skills.git', 'team/skills')).toBe('team-skills');
    expect(sourceIdFor('https://github.com/a/skills.git', ' my repo ')).toBe('my-repo');
    for (const raw of ['../x', 'a/b', '/abs/path']) {
      const id = sourceIdFor('https://github.com/a/skills.git', raw);
      expect(id).toBeTruthy();
      expect(id).not.toMatch(/^\.+$/);
      expect(id).not.toMatch(/[\\/]/);
    }
  });
});