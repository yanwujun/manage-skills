import {
  ensureTargetRepo,
  getTargetRepoConfig,
  isValidGitUrl,
  loadConfig,
  updateTargetRepoConfig,
} from '@manage-skills/core';
import { createNodeFs } from '../io/node-fs.js';
import { createPlatformEnv } from '../io/env.js';
import { createGitRunner } from '../io/git.js';
import { configPath } from '../io/paths.js';

export interface TargetOptions {
  action?: string;
  url?: string;
  path?: string;
  json?: boolean;
}

function fail(message: string): number {
  console.error(message);
  return 1;
}

export async function runTarget(options: TargetOptions): Promise<number> {
  const action = options.action ?? 'status';
  const env = createPlatformEnv();
  const fs = createNodeFs();
  const configFile = configPath(env.homedir);

  if (action === 'set') {
    const url = options.url?.trim();
    if (!url) return fail('用法：manage-skills target set <git-url> [--path <本地目录>]');
    if (!isValidGitUrl(url)) return fail(`不是合法的 git 地址：${url}`);
    const loaded = await loadConfig(fs, configFile);
    if (loaded.error) return fail(loaded.error);
    try {
      const saved = await updateTargetRepoConfig(fs, configFile, {
        url,
        ...(options.path ? { localPath: options.path } : {}),
      });
      console.log(`目标仓库已保存：${saved?.url}`);
      if (saved?.localPath) console.log(`  本地路径：${saved.localPath}`);
      return 0;
    } catch (error) {
      return fail(error instanceof Error ? error.message : String(error));
    }
  }

  if (action !== 'status') {
    return fail(`未知子命令：${action}（支持 set/status）`);
  }

  const loaded = await loadConfig(fs, configFile);
  if (loaded.error) return fail(loaded.error);
  const targetRepo = getTargetRepoConfig(loaded.config);
  if (!targetRepo) return fail('尚未配置目标仓库，请先执行 manage-skills target set <git-url>');

  const git = createGitRunner();
  try {
    const resolved = await ensureTargetRepo(fs, git, targetRepo, env.homedir);
    const status = git.status ? await git.status(resolved.root).catch(() => null) : null;
    if (options.json) {
      console.log(
        JSON.stringify(
          {
            url: targetRepo.url,
            root: resolved.root,
            cloned: resolved.cloned,
            branch: status?.branch,
            dirty: status?.dirty,
          },
          null,
          2,
        ),
      );
      return 0;
    }
    console.log(`目标仓库：${targetRepo.url}`);
    console.log(`  本地路径：${resolved.root}${resolved.cloned ? '（本次克隆）' : ''}`);
    if (status) {
      console.log(`  当前分支：${status.branch}`);
      console.log(`  未提交文件：${status.dirty}`);
      if (status.dirty > 0) {
        console.log(`  提交与推送：cd "${resolved.root}" && git add -A && git commit && git push`);
      }
    }
    return 0;
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
}