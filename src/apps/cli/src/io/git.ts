import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { isSafeGitRevision, isValidGitUrl, type SourceGitRunner } from '@manage-skills/core';

const run = promisify(execFile);

/** 远程 hub / 源仓库的访问能力：只调用用户本机 git，不自建网络请求。 */
export function createGitRunner(): SourceGitRunner {
  return {
    async clone(url, targetDir) {
      if (!isValidGitUrl(url)) throw new Error(`不是合法的 git 地址：${url}`);
      await run('git', ['clone', '--', url, targetDir]);
    },
    async pull(dir) {
      await run('git', ['-C', dir, 'pull', '--ff-only']);
    },
    async head(dir) {
      const { stdout } = await run('git', ['-C', dir, 'rev-parse', 'HEAD']);
      return stdout.trim();
    },
    async diffNames(dir, from, to) {
      if (!isSafeGitRevision(from)) throw new Error(`不是合法的 git revision：${from}`);
      if (!isSafeGitRevision(to)) throw new Error(`不是合法的 git revision：${to}`);
      const { stdout } = await run('git', ['-C', dir, 'diff', '--name-only', from, to, '--']);
      return stdout
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
    },
    async status(dir) {
      const [{ stdout: branchOut }, { stdout: statusOut }] = await Promise.all([
        run('git', ['-C', dir, 'rev-parse', '--abbrev-ref', 'HEAD']),
        run('git', ['-C', dir, 'status', '--porcelain']),
      ]);
      return {
        branch: branchOut.trim(),
        dirty: statusOut.split(/\r?\n/).filter(Boolean).length,
      };
    },
  };
}