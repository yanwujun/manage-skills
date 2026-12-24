import { describe, expect, it } from 'vitest';
import { scanSourceRepo, sourceIdFor } from '../src/index.js';
import { createMemoryFs } from './helpers/memory-fs.js';

const ROOT = '/cache/sources/example';
const SKILL = (dir: string, name: string, body = '正文') =>
  `---\nname: ${name}\ndescription: ${name} 描述\n---\n\n${body}\n`;

describe('源仓库扫描', () => {
  it('递归发现技能并忽略构建目录', async () => {
    const memory = createMemoryFs({
      [`${ROOT}/LICENSE`]: 'MIT License\n\nCopyright',
      [`${ROOT}/skills/alpha/SKILL.md`]: SKILL('alpha', 'alpha'),
      [`${ROOT}/skills/beta/SKILL.md`]: SKILL('beta', 'beta'),
      [`${ROOT}/skills/beta/scripts/run.sh`]: 'echo hi',
      [`${ROOT}/node_modules/pkg/SKILL.md`]: SKILL('pkg', 'pkg'),
      [`${ROOT}/dist/SKILL.md`]: SKILL('dist', 'dist'),
      [`${ROOT}/nested/deep/gamma/SKILL.md`]: SKILL('gamma', 'gamma'),
    });

    const result = await scanSourceRepo(memory.fs, ROOT);
    expect(result.skills.map((skill) => skill.relativeDir)).toEqual([
      'nested/deep/gamma',
      'skills/alpha',
      'skills/beta',
    ]);
    expect(result.license).toBe('MIT License');
    expect(result.warnings).toEqual([]);
  });

  it('超过上限时截断并报告数量', async () => {
    const memory = createMemoryFs({
      [`${ROOT}/a/SKILL.md`]: SKILL('a', 'a'),
      [`${ROOT}/b/SKILL.md`]: SKILL('b', 'b'),
      [`${ROOT}/c/SKILL.md`]: SKILL('c', 'c'),
    });

    const result = await scanSourceRepo(memory.fs, ROOT, { maxSkills: 2 });
    expect(result.skills.map((skill) => skill.name)).toEqual(['a', 'b']);
    expect(result.totalFound).toBe(3);
    expect(result.truncated).toBe(1);
  });

  it('不跟随符号链接', async () => {
    const memory = createMemoryFs(
      {
        [`${ROOT}/real/SKILL.md`]: SKILL('real', 'real'),
        ['/outside/SKILL.md']: SKILL('outside', 'outside'),
      },
      { [`${ROOT}/linked`]: '/outside' },
    );

    const result = await scanSourceRepo(memory.fs, ROOT);
    expect(result.skills.map((skill) => skill.name)).toEqual(['real']);
    expect(result.warnings.some((item) => item.includes('符号链接'))).toBe(true);
  });

  it('超大附属文件被跳过并告警，但技能仍可索引', async () => {
    const memory = createMemoryFs({
      [`${ROOT}/big/SKILL.md`]: SKILL('big', 'big'),
      [`${ROOT}/big/blob.bin`]: 'x'.repeat(200),
    });

    const result = await scanSourceRepo(memory.fs, ROOT, { maxFileBytes: 50 });
    expect(result.skills).toHaveLength(1);
    expect(result.warnings.some((item) => item.includes('超大文件'))).toBe(true);
  });

  it('非有效 UTF-8 的 SKILL.md 标为 invalid 而不是静默乱码', async () => {
    const memory = createMemoryFs({
      [`${ROOT}/bad/LICENSE`]: 'MIT',
    });
    memory.binaryFiles.set(
      `${ROOT}/bad/SKILL.md`,
      Uint8Array.from([0xd6, 0xd0, 0xce, 0xc4]),
    );
    await memory.fs.mkdirp(`${ROOT}/bad`);
    const result = await scanSourceRepo(memory.fs, ROOT);
    expect(result.skills).toHaveLength(1);
    expect(result.skills[0]?.status).toBe('invalid');
    expect(result.skills[0]?.error).toContain('UTF-8');
  });

  it('非 UTF-8 的 LICENSE 不导致源扫描崩溃', async () => {
    const memory = createMemoryFs({
      [`${ROOT}/alpha/SKILL.md`]: SKILL('alpha', 'alpha'),
    });
    memory.binaryFiles.set(`${ROOT}/LICENSE`, Uint8Array.from([0xd6, 0xd0, 0xce, 0xc4]));
    const result = await scanSourceRepo(memory.fs, ROOT);
    expect(result.license).toBeNull();
    expect(result.skills).toHaveLength(1);
  });

  it('超过 maxFileBytes 的 SKILL.md 标记 invalid 且不整文件读取，其余技能正常', async () => {
    const bigPath = `${ROOT}/big/SKILL.md`;
    const memory = createMemoryFs({
      [bigPath]: SKILL('big', 'big', 'x'.repeat(300)),
      [`${ROOT}/ok/SKILL.md`]: SKILL('ok', 'ok'),
    });
    const reads: string[] = [];
    const countingFs = {
      ...memory.fs,
      async readFile(path: string) {
        reads.push(path);
        return memory.fs.readFile(path);
      },
    };

    const result = await scanSourceRepo(countingFs, ROOT, { maxFileBytes: 120 });
    const big = result.skills.find((skill) => skill.relativeDir === 'big');
    const ok = result.skills.find((skill) => skill.relativeDir === 'ok');
    expect(big?.status).toBe('invalid');
    expect(big?.error).toContain('大小上限');
    expect(ok?.status).toBe('ok');
    expect(reads.includes(bigPath)).toBe(false);
    expect(result.warnings.some((item) => item.includes('超大'))).toBe(true);
  });

  it('超过 maxFileBytes 的 LICENSE 不读取且记录告警', async () => {
    const licensePath = `${ROOT}/LICENSE`;
    const memory = createMemoryFs({
      [licensePath]: 'x'.repeat(300),
      [`${ROOT}/ok/SKILL.md`]: SKILL('ok', 'ok'),
    });
    const reads: string[] = [];
    const countingFs = {
      ...memory.fs,
      async readFile(path: string) {
        reads.push(path);
        return memory.fs.readFile(path);
      },
    };

    const result = await scanSourceRepo(countingFs, ROOT, { maxFileBytes: 120 });
    expect(result.license).toBeNull();
    expect(reads.includes(licensePath)).toBe(false);
    expect(result.warnings.some((item) => item.includes('超大 LICENSE'))).toBe(true);
    expect(result.skills[0]?.status).toBe('ok');
  });
});

describe('技能目录 hash', () => {
  it('仅附属文件变化也会改变 hash', async () => {
    const base = {
      [`${ROOT}/alpha/SKILL.md`]: SKILL('alpha', 'alpha'),
      [`${ROOT}/alpha/scripts/run.sh`]: 'echo v1',
    };
    const first = await scanSourceRepo(createMemoryFs(base).fs, ROOT);
    const second = await scanSourceRepo(
      createMemoryFs({ ...base, [`${ROOT}/alpha/scripts/run.sh`]: 'echo v2' }).fs,
      ROOT,
    );
    expect(first.skills[0]?.hash).not.toBe(second.skills[0]?.hash);
  });

  it('文件删除会改变 hash', async () => {
    const withExtra = await scanSourceRepo(
      createMemoryFs({
        [`${ROOT}/alpha/SKILL.md`]: SKILL('alpha', 'alpha'),
        [`${ROOT}/alpha/extra.md`]: 'extra',
      }).fs,
      ROOT,
    );
    const withoutExtra = await scanSourceRepo(
      createMemoryFs({ [`${ROOT}/alpha/SKILL.md`]: SKILL('alpha', 'alpha') }).fs,
      ROOT,
    );
    expect(withExtra.skills[0]?.hash).not.toBe(withoutExtra.skills[0]?.hash);
  });

  it('内容相同的两个目录 hash 相同', async () => {
    const result = await scanSourceRepo(
      createMemoryFs({
        [`${ROOT}/a/SKILL.md`]: SKILL('same', 'same'),
        [`${ROOT}/b/SKILL.md`]: SKILL('same', 'same'),
      }).fs,
      ROOT,
    );
    expect(result.skills[0]?.hash).toBe(result.skills[1]?.hash);
  });

  it('sourceIdFor 对不同 URL 稳定区分', () => {
    expect(sourceIdFor('https://github.com/a/x.git')).not.toBe(
      sourceIdFor('https://github.com/a/y.git'),
    );
  });
});