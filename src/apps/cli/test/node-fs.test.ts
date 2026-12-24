import { promises as fsp } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createNodeFs } from '../src/io/node-fs.js';

const dirLinkType = process.platform === 'win32' ? 'junction' : 'dir';

let workDir = '';
let fs = createNodeFs();

beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), 'manage-skills-node-fs-'));
  await fsp.mkdir(join(workDir, 'real'), { recursive: true });
  await writeFile(join(workDir, 'real', 'SKILL.md'), '# real', 'utf8');
  await writeFile(join(workDir, 'plain.txt'), 'plain', 'utf8');
  await fsp.symlink(join(workDir, 'real'), join(workDir, 'dir-link'), dirLinkType);
  await fsp.symlink(join(workDir, 'plain.txt'), join(workDir, 'file-link'), 'file');
  await fsp.symlink(join(workDir, 'missing'), join(workDir, 'broken-link'), 'file');
  fs = createNodeFs();
});

afterAll(async () => {
  if (workDir) await rm(workDir, { recursive: true, force: true });
});

describe('createNodeFs', () => {
  it('readDir 跟随链接目标并标记 isSymbolicLink', async () => {
    const entries = await fs.readDir(workDir);
    const byName = new Map(entries.map((entry) => [entry.name, entry]));

    expect(byName.get('real')).toMatchObject({ isDirectory: true, isSymbolicLink: false });
    expect(byName.get('dir-link')).toMatchObject({ isDirectory: true, isSymbolicLink: true });
    expect(byName.get('file-link')).toMatchObject({ isFile: true, isSymbolicLink: true });
    expect(byName.get('broken-link')).toMatchObject({
      isFile: false,
      isDirectory: false,
      isSymbolicLink: true,
    });
  });

  it('writeTextFileExclusive 首次成功、已存在返回 false 且不覆盖原内容', async () => {
    const lock = join(workDir, 'exclusive.lock');
    await expect(fs.writeTextFileExclusive?.(lock, 'first')).resolves.toBe(true);
    await expect(fs.writeTextFileExclusive?.(lock, 'second')).resolves.toBe(false);
    await expect(fsp.readFile(lock, 'utf8')).resolves.toBe('first');
  });

  it('writeFileAtomic 按原始字节写盘，非 UTF-8 内容不被改写', async () => {
    const target = join(workDir, 'gbk.txt');
    const bytes = Uint8Array.from([0xd6, 0xd0, 0xce, 0xc4, 0xff]);
    await fs.writeFileAtomic?.(target, bytes);
    expect(Array.from(await fsp.readFile(target))).toEqual(Array.from(bytes));
  });

  it('realpath 解析链接并在目标不存在时返回 null', async () => {
    const real = await fs.realpath?.(join(workDir, 'real'));
    const link = await fs.realpath?.(join(workDir, 'dir-link'));
    expect(link).toBe(real);

    await expect(fs.realpath?.(join(workDir, 'broken-link'))).resolves.toBeNull();
  });
});