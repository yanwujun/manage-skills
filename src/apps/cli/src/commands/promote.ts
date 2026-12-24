import { promises as fsp } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import {
  ensureTargetRepo,
  getTargetRepoConfig,
  loadConfig,
  loadIndex,
  promoteSkill,
  type PromotionHost,
  type SkillRecord,
} from '@manage-skills/core';
import { createNodeFs } from '../io/node-fs.js';
import { createPlatformEnv } from '../io/env.js';
import { createGitRunner } from '../io/git.js';
import {
  backupsDir,
  configPath,
  indexPath,
  promotionsPath,
} from '../io/paths.js';

export interface PromoteOptions {
  target?: string;
  path?: string;
  json?: boolean;
}

function fail(message: string): number {
  console.error(message);
  return 1;
}

async function removeDirQuiet(path: string): Promise<void> {
  await fsp.rm(path, { recursive: true, force: true });
}

async function resolveRealPath(path: string): Promise<string> {
  const absolute = resolve(path);
  try {
    return await fsp.realpath(absolute);
  } catch {
    const parent = dirname(absolute);
    if (parent === absolute) return absolute;
    return join(await resolveRealPath(parent), basename(absolute));
  }
}

function isWithinDirectory(child: string, parent: string): boolean {
  const rel = relative(resolve(parent), resolve(child));
  if (rel === '' || isAbsolute(rel)) return false;
  const firstSegment = rel.split(/[\\/]+/)[0];
  return firstSegment !== '..';
}

async function assertRealPathWithin(
  child: string,
  parent: string,
  label: string,
): Promise<void> {
  const realChild = await resolveRealPath(child);
  const realParent = await resolveRealPath(parent);
  if (!isWithinDirectory(realChild, realParent)) {
    throw new Error(`${label}不在允许目录内：${child}`);
  }
}

async function copyDirRecursive(from: string, to: string): Promise<void> {
  await fsp.mkdir(to, { recursive: true });
  const entries = await fsp.readdir(from, { withFileTypes: true });
  for (const entry of entries) {
    const source = join(from, entry.name);
    const target = join(to, entry.name);
    const stat = await fsp.lstat(source);
    if (stat.isSymbolicLink()) continue;
    if (stat.isDirectory()) {
      await copyDirRecursive(source, target);
    } else if (stat.isFile()) {
      await fsp.copyFile(source, target);
    }
  }
}

/** Node 端提升 host：递归复制、替换前备份、失败可回退。 */
export function createNodePromotionHost(targetRoot: string, backupRoot: string): PromotionHost {
  return {
    async copySkillDir(fromDir, toDir, options) {
      const keptRoot = join(targetRoot, 'kept');
      if (!isWithinDirectory(toDir, keptRoot)) {
        throw new Error(`提升目标不在目标仓库 kept 目录内：${toDir}`);
      }
      await assertRealPathWithin(toDir, keptRoot, '提升目标');
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const tempDir = join(keptRoot, `.tmp-${Date.now()}-${Math.random().toString(36).slice(2)}`);
      await assertRealPathWithin(tempDir, keptRoot, '提升临时目录');
      await removeDirQuiet(tempDir);
      try {
        await copyDirRecursive(fromDir, tempDir);

        let backup: string | null = null;
        if (options.replace) {
          const existing = await fsp.stat(toDir).catch(() => null);
          if (existing) {
            backup = join(backupRoot, `promote-${stamp}`, 'kept', basename(toDir) || 'skill');
            await assertRealPathWithin(backup, backupRoot, '提升替换备份');
            await fsp.mkdir(dirname(backup), { recursive: true });
            await fsp.rename(toDir, backup);
          }
        }
        try {
          await fsp.rename(tempDir, toDir);
        } catch (error) {
          if (backup) await fsp.rename(backup, toDir).catch(() => undefined);
          throw error;
        }
      } catch (error) {
        await removeDirQuiet(tempDir);
        throw error;
      }
    },
  };
}

function findSkill(skills: SkillRecord[], target: string, path?: string): SkillRecord | SkillRecord[] | null {
  if (path) {
    const exact = skills.find((skill) => skill.path === path);
    return exact ?? null;
  }
  const matches = skills.filter(
    (skill) =>
      skill.frontmatter.name === target ||
      skill.relativePath === target ||
      skill.path === target ||
      skill.path.replace(/[\\/]SKILL\.md$/i, '').endsWith(`/${target}`),
  );
  if (matches.length <= 1) return matches[0] ?? null;
  return matches;
}

export async function runPromote(options: PromoteOptions): Promise<number> {
  const target = options.target?.trim();
  if (!target) return fail('用法：manage-skills promote <技能名|路径> [--path <SKILL.md>]');

  const env = createPlatformEnv();
  const fs = createNodeFs();
  const git = createGitRunner();
  const configFile = configPath(env.homedir);
  const loaded = await loadConfig(fs, configFile);
  if (loaded.error) return fail(loaded.error);
  const targetRepo = getTargetRepoConfig(loaded.config);
  if (!targetRepo) return fail('尚未配置目标仓库，请先执行 manage-skills target set <git-url>');

  const index = await loadIndex(fs, indexPath(env.homedir));
  if (index.error) return fail(index.error);
  if (!index.index) return fail('索引不存在，请先运行 manage-skills scan');

  const found = findSkill(index.index.skills, target, options.path);
  if (!found) return fail(`找不到技能：${target}`);
  if (Array.isArray(found)) {
    console.error(`技能名有歧义，请用 --path 指定：`);
    for (const item of found) console.error(`  ${item.path}`);
    return 1;
  }

  const resolved = await ensureTargetRepo(fs, git, targetRepo, env.homedir);
  const host = createNodePromotionHost(resolved.root, backupsDir(env.homedir));
  try {
    const result = await promoteSkill({
      record: found,
      targetRoot: resolved.root,
      ledgerPath: promotionsPath(env.homedir),
      fs,
      host,
      caseInsensitive: process.platform === 'win32',
    });
    const status = git.status ? await git.status(resolved.root).catch(() => null) : null;
    if (options.json) {
      console.log(
        JSON.stringify(
          { ...result, targetRoot: resolved.root, branch: status?.branch, dirty: status?.dirty },
          null,
          2,
        ),
      );
      return 0;
    }
    console.log(`已提升 ${result.skillName} -> ${result.relativeDir}`);
    if (result.conflict) console.log('  同名来源冲突，已追加后缀');
    console.log(`  目标仓库：${resolved.root}`);
    if (status) {
      console.log(`  当前分支：${status.branch}，未提交文件：${status.dirty}`);
      console.log('  提交与推送（工具不执行）：');
      console.log(`    cd "${resolved.root}"`);
      console.log(`    git add "${result.relativeDir}"`);
      console.log(`    git commit -m "promote: ${result.skillName}"`);
      console.log('    git push');
    }
    return 0;
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
}