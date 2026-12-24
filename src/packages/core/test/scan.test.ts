import { describe, expect, it } from 'vitest';
import {
  scanInstance,
  scanInstances,
  sha256Hex,
  utf8Encode,
  type AgentInstance,
} from '../src/index.js';
import { createMemoryFs } from './helpers/memory-fs.js';

const CLAUDE: AgentInstance = {
  id: 'claude',
  agent: 'claude-code',
  root: '/home/dev/.claude/skills',
  scope: 'global',
  os: 'linux',
};

const CURSOR: AgentInstance = {
  id: 'cursor',
  agent: 'cursor',
  root: '/home/dev/.cursor/skills',
  scope: 'global',
  os: 'linux',
};

const PDF = '---\nname: pdf-toolkit\ndescription: PDF 工具\n---\n\n# PDF\n';
const BROKEN = '# 没有 frontmatter\n';
const REVIEW = '---\nname: code-review\ndescription: 审查\n---\n';

describe('scanInstances', () => {
  it('扫描多个实例并按路径排序', async () => {
    const memory = createMemoryFs({
      '/home/dev/.claude/skills/pdf-toolkit/SKILL.md': PDF,
      '/home/dev/.claude/skills/broken/SKILL.md': BROKEN,
      '/home/dev/.cursor/skills/code-review/SKILL.md': REVIEW,
      '/home/dev/.claude/skills/readme.md': 'not a skill',
    });

    const records = await scanInstances(memory.fs, [CLAUDE, CURSOR]);

    expect(records).toHaveLength(3);
    expect(records.map((item) => item.frontmatter.name)).toEqual([
      'broken',
      'pdf-toolkit',
      'code-review',
    ]);
    expect(records.find((item) => item.frontmatter.name === 'broken')?.status).toBe('invalid');
    expect(records.find((item) => item.frontmatter.name === 'pdf-toolkit')?.status).toBe('ok');
  });

  it('记录 hash、大小与相对路径', async () => {
    const memory = createMemoryFs({ '/home/dev/.claude/skills/pdf-toolkit/SKILL.md': PDF });
    const [record] = await scanInstance(memory.fs, CLAUDE);
    expect(record?.hash).toBe(sha256Hex(utf8Encode(PDF)));
    expect(record?.relativePath).toBe('pdf-toolkit/SKILL.md');
    expect(record?.size).toBe(utf8Encode(PDF).length);
    expect(record?.agent).toBe('claude-code');
  });

  it('缺少 name 时用目录名补齐', async () => {
    const memory = createMemoryFs({
      '/home/dev/.claude/skills/no-name/SKILL.md': '---\ndescription: 无名\n---\n',
    });
    const [record] = await scanInstance(memory.fs, CLAUDE);
    expect(record?.frontmatter.name).toBe('no-name');
  });

  it('Hermes category 层级的技能可被扫描', async () => {
    const hermes: AgentInstance = {
      id: 'hermes',
      agent: 'hermes',
      root: '/home/dev/.hermes/skills',
      scope: 'global',
      os: 'linux',
    };
    const memory = createMemoryFs({ '/home/dev/.hermes/skills/tools/web-scraper/SKILL.md': REVIEW });
    const [record] = await scanInstance(memory.fs, hermes);
    expect(record?.relativePath).toBe('tools/web-scraper/SKILL.md');
  });

  it('超过 maxDepth 的目录不再深入', async () => {
    const memory = createMemoryFs({
      '/home/dev/.claude/skills/a/b/c/d/e/SKILL.md': REVIEW,
    });
    const shallow = await scanInstance(memory.fs, CLAUDE, { maxDepth: 3 });
    const deep = await scanInstance(memory.fs, CLAUDE, { maxDepth: 6 });
    expect(shallow).toHaveLength(0);
    expect(deep).toHaveLength(1);
  });

  it('读取失败的文件记录为 invalid 而不是崩溃', async () => {
    const memory = createMemoryFs({ '/home/dev/.claude/skills/x/SKILL.md': REVIEW });
    const failing = {
      ...memory.fs,
      readFile: async () => {
        throw new Error('EACCES');
      },
    };
    const [record] = await scanInstance(failing, CLAUDE);
    expect(record?.status).toBe('invalid');
    expect(record?.error).toContain('读取失败');
  });
});

describe('目录符号链接', () => {
  it('跟随链接目录并记录 linkTarget', async () => {
    const memory = createMemoryFs(
      { '/hub/skills/pdf-toolkit/SKILL.md': PDF },
      { '/home/dev/.cursor/skills/pdf-toolkit': '/hub/skills/pdf-toolkit' },
    );

    const [record] = await scanInstance(memory.fs, CURSOR);
    expect(record?.relativePath).toBe('pdf-toolkit/SKILL.md');
    expect(record?.link).toBe('symlink');
    expect(record?.linkTarget).toBe('/hub/skills/pdf-toolkit/SKILL.md');
  });

  it('两个链接指向同一目录只产生一条记录', async () => {
    const memory = createMemoryFs(
      { '/hub/skills/pdf-toolkit/SKILL.md': PDF },
      {
        '/home/dev/.cursor/skills/a': '/hub/skills/pdf-toolkit',
        '/home/dev/.cursor/skills/b': '/hub/skills/pdf-toolkit',
      },
    );

    const records = await scanInstance(memory.fs, CURSOR);
    expect(records).toHaveLength(1);
  });

  it('链接环不会无限递归', async () => {
    const memory = createMemoryFs(
      { '/hub/skills/pdf-toolkit/SKILL.md': PDF },
      { '/hub/skills/pdf-toolkit/loop': '/hub/skills/pdf-toolkit' },
    );

    const records = await scanInstance(memory.fs, {
      ...CURSOR,
      id: 'cursor-hub',
      root: '/hub/skills',
    });
    expect(records).toHaveLength(1);
    expect(records[0]?.relativePath).toBe('pdf-toolkit/SKILL.md');
  });

  it('跳过 .skills 目录中的副本', async () => {
    const memory = createMemoryFs({
      '/home/dev/.claude/skills/router/SKILL.md': REVIEW,
      '/home/dev/.claude/skills/router/.skills/copy/SKILL.md': PDF,
    });

    const records = await scanInstance(memory.fs, CLAUDE);
    expect(records).toHaveLength(1);
    expect(records[0]?.relativePath).toBe('router/SKILL.md');
  });

  it('caseInsensitive 开启时不同大小写的同一真实路径只收录一次', async () => {
    const content = '---\nname: dup\ndescription: 重复\n---\n';
    const memory = createMemoryFs(
      { '/hub/x/SKILL.md': content, '/HUB/x/SKILL.md': content },
      {
        '/home/dev/.cursor/skills/a': '/hub/x',
        '/home/dev/.cursor/skills/b': '/HUB/x',
      },
    );

    const sensitive = await scanInstance(memory.fs, CURSOR, { caseInsensitive: false });
    const insensitive = await scanInstance(memory.fs, CURSOR, { caseInsensitive: true });
    expect(sensitive).toHaveLength(2);
    expect(insensitive).toHaveLength(1);
  });
});

describe('Magpie 路由生成物', () => {
  const ROUTER = [
    '---',
    'name: magpie-skills',
    'description: 技能路由',
    '---',
    '',
    '# The user\'s skills',
    '',
    'SKILL.md: `/home/dev/.cursor/skills/magpie-skills/.skills/a/SKILL.md`',
    '',
  ].join('\n');

  it('三条件同时满足时标记为 magpie-router', async () => {
    const memory = createMemoryFs({ '/home/dev/.cursor/skills/magpie-skills/SKILL.md': ROUTER });
    const [record] = await scanInstance(memory.fs, CURSOR);
    expect(record?.generated).toBe('magpie-router');
  });

  it('同名手写技能不标记为生成物', async () => {
    const handWritten = '---\nname: magpie-skills\ndescription: 自写\n---\n\n# 我的技能\n';
    const memory = createMemoryFs({ '/home/dev/.cursor/skills/magpie-skills/SKILL.md': handWritten });
    const [record] = await scanInstance(memory.fs, CURSOR);
    expect(record?.generated).toBeUndefined();
  });
});

describe('扫描容错', () => {
  it('realpath 对越界或失效链接报错时不中断整次扫描', async () => {
    const memory = createMemoryFs({
      '/home/dev/.cursor/skills/ok/SKILL.md': PDF,
      '/home/dev/.cursor/skills/bad/SKILL.md': PDF,
    });
    const fs = {
      ...memory.fs,
      async realpath(path: string) {
        if (path.includes('bad')) throw new Error('读取目标经链接指向授权范围之外');
        return memory.fs.realpath?.(path) ?? path;
      },
    };
    const records = await scanInstance(fs, CURSOR);
    expect(records.map((item) => item.path).sort()).toEqual([
      '/home/dev/.cursor/skills/bad/SKILL.md',
      '/home/dev/.cursor/skills/ok/SKILL.md',
    ]);
  });
});