import {
  buildSourceRecords,
  buildSourceReview,
  getSourceState,
  getSourcesConfig,
  isValidGitUrl,
  loadConfig,
  loadSourcesState,
  markSkillsReviewed,
  markSourceRemoved,
  removeSourceState,
  replaceSourceRecords,
  scanSourceRepo,
  sourceIdFor,
  updateSourceState,
  updateSourcesConfig,
  type SourceConfig,
  type SourcePullState,
} from '@manage-skills/core';
import { createNodeFs } from '../io/node-fs.js';
import { createPlatformEnv } from '../io/env.js';
import { createGitRunner } from '../io/git.js';
import {
  configPath,
  indexPath,
  sourceCacheDir,
  sourcesStatePath,
} from '../io/paths.js';

export interface SourceCommandOptions {
  action?: string;
  target?: string;
  id?: string;
  label?: string;
  maxSkills?: string;
  confirm?: boolean;
  skip?: string[];
  json?: boolean;
}

function fail(message: string, json?: boolean): number {
  if (json) {
    console.log(JSON.stringify({ ok: false, error: message }, null, 2));
  } else {
    console.error(message);
  }
  return 1;
}

function sourceJson(
  id: string,
  source: SourceConfig,
  state?: SourcePullState,
): Record<string, unknown> {
  return {
    id,
    sourceId: id,
    url: source.url,
    label: source.label ?? null,
    enabled: source.enabled !== false,
    confirmed: Boolean(state?.confirmed),
    status: state?.confirmed ? 'confirmed' : 'pending',
    revision: state?.headCommit ?? null,
    headCommit: state?.headCommit ?? null,
    lastSuccessAt: state?.lastSuccessAt ?? null,
    error: state?.error ?? null,
    pending: state?.pending ?? null,
  };
}

function maxSkillsOf(source: SourceConfig, option?: string): number {
  const parsed = option ? Number.parseInt(option, 10) : NaN;
  if (Number.isInteger(parsed) && parsed > 0) return parsed;
  return source.maxSkills ?? 1000;
}

async function ensureCache(
  fs: ReturnType<typeof createNodeFs>,
  git: ReturnType<typeof createGitRunner>,
  url: string,
  cacheDir: string,
): Promise<void> {
  const stat = await fs.stat(cacheDir);
  if (stat?.isDirectory) {
    await git.pull(cacheDir);
  } else {
    await git.clone(url, cacheDir);
  }
}

async function confirmFirstImport(
  fs: ReturnType<typeof createNodeFs>,
  statePath: string,
  sourceId: string,
  head: string,
  entries: Array<{ relativeDir: string; hash: string }>,
  license: string | null,
): Promise<SourcePullState> {
  const updates: Record<string, { hash: string; reviewedCommit: string }> = {};
  for (const entry of entries) {
    updates[entry.relativeDir] = { hash: entry.hash, reviewedCommit: head };
  }
  await markSkillsReviewed(fs, statePath, sourceId, updates);
  return updateSourceState(fs, statePath, sourceId, {
    confirmed: true,
    headCommit: head,
    lastSuccessAt: new Date().toISOString(),
    error: null,
    pending: { skillCount: entries.length, license },
  });
}

async function addSource(options: SourceCommandOptions): Promise<number> {
  const url = options.target?.trim();
  if (!url) return fail('用法：manage-skills source add <git-url> [--confirm]', options.json);
  if (!isValidGitUrl(url)) return fail(`不是合法的 git 地址：${url}`, options.json);

  const env = createPlatformEnv();
  const fs = createNodeFs();
  const git = createGitRunner();
  const configFile = configPath(env.homedir);
  const statePath = sourcesStatePath(env.homedir);

  const loaded = await loadConfig(fs, configFile);
  if (loaded.error) return fail(loaded.error, options.json);
  const sources = getSourcesConfig(loaded.config);
  const sourceId = sourceIdFor(url, options.id);
  const existing = sources.find((item) => sourceIdFor(item.url, item.id) === sourceId);
  const entry: SourceConfig = {
    ...(existing ?? {}),
    id: sourceId,
    url,
    ...(options.label ? { label: options.label } : {}),
    ...(options.maxSkills ? { maxSkills: maxSkillsOf({ url }, options.maxSkills) } : {}),
  };
  if (!existing) {
    await updateSourcesConfig(fs, configFile, [...sources, entry]);
  }

  const cacheDir = sourceCacheDir(env.homedir, sourceId);
  try {
    await ensureCache(fs, git, url, cacheDir);
  } catch (error) {
    return fail(`拉取失败：${error instanceof Error ? error.message : String(error)}`, options.json);
  }

  const head = await git.head(cacheDir);
  const scan = await scanSourceRepo(fs, cacheDir, { maxSkills: maxSkillsOf(entry) });
  const previous = await getSourceState(fs, statePath, sourceId);

  let state: SourcePullState;
  if (options.confirm) {
    state = previous?.confirmed
      ? await updateSourceState(fs, statePath, sourceId, {
          confirmed: true,
          headCommit: head,
          lastSuccessAt: new Date().toISOString(),
          error: null,
          pending: { skillCount: scan.skills.length, license: scan.license },
        })
      : await confirmFirstImport(fs, statePath, sourceId, head, scan.skills, scan.license);
  } else {
    state = await updateSourceState(fs, statePath, sourceId, {
      confirmed: previous?.confirmed ?? false,
      headCommit: head,
      error: null,
      pending: { skillCount: scan.skills.length, license: scan.license },
    });
  }

  if (state.confirmed) {
    const records = buildSourceRecords(
      { id: sourceId, url, label: entry.label },
      cacheDir,
      scan.skills,
      scan.license,
      state,
    );
    await replaceSourceRecords(fs, indexPath(env.homedir), sourceId, records);
  }

  if (options.json) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          action: 'add',
          ...sourceJson(sourceId, entry, state),
          cacheDir,
          skills: scan.skills.length,
          skillCount: scan.skills.length,
          totalFound: scan.totalFound,
          truncated: scan.truncated,
          license: scan.license,
          warnings: scan.warnings,
        },
        null,
        2,
      ),
    );
    return 0;
  }
  console.log(`源 ${sourceId}`);
  console.log(`  URL：${url}`);
  console.log(`  缓存：${cacheDir}`);
  console.log(`  技能：${scan.skills.length}（发现 ${scan.totalFound}，截断 ${scan.truncated}）`);
  console.log(`  LICENSE：${scan.license ?? '未声明'}`);
  if (scan.warnings.length) console.log(`  告警：${scan.warnings.slice(0, 5).join('；')}`);
  console.log(state.confirmed ? '  状态：已接入' : '  状态：待确认（加 --confirm 后进入索引）');
  return 0;
}

async function listSources(options: SourceCommandOptions): Promise<number> {
  const env = createPlatformEnv();
  const fs = createNodeFs();
  const loaded = await loadConfig(fs, configPath(env.homedir));
  if (loaded.error) return fail(loaded.error, options.json);
  const sources = getSourcesConfig(loaded.config);
  if (sources.length === 0) {
    if (options.json) console.log(JSON.stringify([], null, 2));
    else console.log('尚未配置源仓库。');
    return 0;
  }
  const state = await loadSourcesState(fs, sourcesStatePath(env.homedir));
  if (state.error) return fail(state.error, options.json);
  if (options.json) {
    const items = sources.map((source) => {
      const id = sourceIdFor(source.url, source.id);
      return sourceJson(id, source, state.state.sources[id]);
    });
    console.log(JSON.stringify(items, null, 2));
    return 0;
  }
  for (const source of sources) {
    const id = sourceIdFor(source.url, source.id);
    const item = state.state.sources[id];
    console.log(
      `${id}\t${item?.confirmed ? '已接入' : '待确认'}\t${source.url}\t${
        item?.lastSuccessAt ?? '未拉取'
      }\t${item?.error ?? ''}`,
    );
  }
  return 0;
}

async function pullSources(options: SourceCommandOptions): Promise<number> {
  const env = createPlatformEnv();
  const fs = createNodeFs();
  const git = createGitRunner();
  const configFile = configPath(env.homedir);
  const statePath = sourcesStatePath(env.homedir);
  const loaded = await loadConfig(fs, configFile);
  if (loaded.error) return fail(loaded.error, options.json);

  const all = getSourcesConfig(loaded.config).filter((source) => source.enabled !== false);
  const targets = options.target
    ? all.filter((source) => sourceIdFor(source.url, source.id) === options.target)
    : all;
  if (targets.length === 0) {
    return fail(`未找到源：${options.target ?? '（列表为空）'}`, options.json);
  }

  let failed = 0;
  const results: Array<Record<string, unknown>> = [];
  for (const source of targets) {
    const id = sourceIdFor(source.url, source.id);
    const cacheDir = sourceCacheDir(env.homedir, id);
    try {
      await ensureCache(fs, git, source.url, cacheDir);
      const head = await git.head(cacheDir);
      const scan = await scanSourceRepo(fs, cacheDir, { maxSkills: maxSkillsOf(source) });
      const previous = await getSourceState(fs, statePath, id);
      const state = await updateSourceState(fs, statePath, id, {
        headCommit: head,
        lastSuccessAt: new Date().toISOString(),
        error: null,
        pending: { skillCount: scan.skills.length, license: scan.license },
      });
      if (state.confirmed) {
        const records = buildSourceRecords(
          { id, url: source.url, label: source.label },
          cacheDir,
          scan.skills,
          scan.license,
          previous ?? state,
        );
        await replaceSourceRecords(fs, indexPath(env.homedir), id, records);
      }
      if (options.json) {
        results.push({
          ok: true,
          action: 'pull',
          ...sourceJson(id, source, state),
          skillCount: scan.skills.length,
          skills: scan.skills.length,
          totalFound: scan.totalFound,
          truncated: scan.truncated,
          license: scan.license,
          warnings: scan.warnings,
          updatedIndex: state.confirmed,
        });
      } else {
        console.log(
          `${id}\tOK\t${scan.skills.length} 个技能\t${state.confirmed ? '已更新索引' : '待确认'}`,
        );
      }
    } catch (error) {
      failed += 1;
      const message = error instanceof Error ? error.message : String(error);
      await updateSourceState(fs, statePath, id, { error: message });
      if (options.json) {
        results.push({
          ok: false,
          action: 'pull',
          ...sourceJson(id, source, { confirmed: false, error: message, skills: {} }),
          error: message,
        });
      } else {
        console.error(`${id}\t失败\t${message}`);
      }
    }
  }
  if (options.json) {
    console.log(
      JSON.stringify(
        { ok: failed === 0, action: 'pull', results, failed, total: results.length },
        null,
        2,
      ),
    );
  }
  return failed > 0 ? 1 : 0;
}

async function reviewSource(options: SourceCommandOptions): Promise<number> {
  const id = options.target;
  if (!id) return fail('用法：manage-skills source review <source-id> [--confirm]', options.json);
  const env = createPlatformEnv();
  const fs = createNodeFs();
  const git = createGitRunner();
  const statePath = sourcesStatePath(env.homedir);
  const state = await getSourceState(fs, statePath, id);
  if (!state?.confirmed) return fail(`源未接入或不存在：${id}`, options.json);

  const loaded = await loadConfig(fs, configPath(env.homedir));
  if (loaded.error) return fail(loaded.error, options.json);
  const source = getSourcesConfig(loaded.config).find(
    (item) => sourceIdFor(item.url, item.id) === id,
  );
  if (!source) return fail(`配置中找不到源：${id}`, options.json);

  const cacheDir = sourceCacheDir(env.homedir, id);
  const stat = await fs.stat(cacheDir);
  if (!stat?.isDirectory) {
    return fail(`源缓存不存在，请先执行 source pull ${id}`, options.json);
  }
  const head = await git.head(cacheDir);
  const scan = await scanSourceRepo(fs, cacheDir, { maxSkills: maxSkillsOf(source) });
  const changes = await buildSourceReview(fs, git, cacheDir, scan.skills, state, head);

  if (changes.length === 0) {
    if (options.json) {
      console.log(
        JSON.stringify(
          {
            ok: true,
            action: 'review',
            ...sourceJson(id, source, state),
            changes: [],
            applied: false,
            updated: 0,
            removed: 0,
          },
          null,
          2,
        ),
      );
    } else {
      console.log(`${id}\t无待审变更`);
    }
    return 0;
  }
  const skipped = new Set(options.skip ?? []);
  if (!options.json) {
    for (const change of changes) {
      console.log(`[${change.change}] ${change.relativeDir}（${change.name}）`);
      for (const file of change.files) console.log(`  ${file}`);
    }
  }

  if (!options.confirm) {
    if (options.json) {
      console.log(
        JSON.stringify(
          {
            ok: true,
            action: 'review',
            ...sourceJson(id, source, state),
            changes,
            applied: false,
            updated: 0,
            removed: 0,
            skipped: [...skipped],
          },
          null,
          2,
        ),
      );
    } else {
      console.log('加 --confirm 确认全部；用 --skip <相对目录> 跳过个别技能。');
    }
    return 0;
  }

  const updates: Record<string, { hash: string; reviewedCommit: string }> = {};
  const removed: string[] = [];
  for (const change of changes) {
    if (skipped.has(change.relativeDir)) continue;
    if (change.change === 'deleted') {
      removed.push(change.relativeDir);
    } else if (change.currentHash) {
      updates[change.relativeDir] = { hash: change.currentHash, reviewedCommit: head };
    }
  }
  const next = await markSkillsReviewed(fs, statePath, id, updates, removed);
  const records = buildSourceRecords(
    { id, url: source.url, label: source.label },
    cacheDir,
    scan.skills,
    scan.license,
    next,
  );
  await replaceSourceRecords(fs, indexPath(env.homedir), id, records);
  if (options.json) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          action: 'review',
          ...sourceJson(id, source, next),
          changes,
          applied: true,
          updated: Object.keys(updates).length,
          removed: removed.length,
          skipped: [...skipped],
        },
        null,
        2,
      ),
    );
  } else {
    console.log(`已确认 ${Object.keys(updates).length} 个技能，移除 ${removed.length} 个基准。`);
  }
  return 0;
}

async function removeSource(options: SourceCommandOptions): Promise<number> {
  const id = options.target;
  if (!id) return fail('用法：manage-skills source remove <source-id>', options.json);
  const env = createPlatformEnv();
  const fs = createNodeFs();
  const configFile = configPath(env.homedir);
  const loaded = await loadConfig(fs, configFile);
  if (loaded.error) return fail(loaded.error, options.json);
  const sources = getSourcesConfig(loaded.config);
  const next = sources.filter((item) => sourceIdFor(item.url, item.id) !== id);
  if (next.length === sources.length) return fail(`配置中找不到源：${id}`, options.json);

  await updateSourcesConfig(fs, configFile, next);
  await removeSourceState(fs, sourcesStatePath(env.homedir), id);
  await markSourceRemoved(fs, indexPath(env.homedir), id);
  if (options.json) {
    console.log(
      JSON.stringify({ ok: true, action: 'remove', id, sourceId: id, removed: true }, null, 2),
    );
  } else {
    console.log(`已移除源 ${id}，索引条目标记为 stale。`);
  }
  return 0;
}

export async function runSource(options: SourceCommandOptions): Promise<number> {
  switch (options.action ?? 'list') {
    case 'add':
      return addSource(options);
    case 'list':
      return listSources(options);
    case 'pull':
      return pullSources(options);
    case 'review':
      return reviewSource(options);
    case 'remove':
      return removeSource(options);
    default:
      return fail(
        `未知子命令：${options.action}（支持 add/list/pull/review/remove）`,
        options.json,
      );
  }
}
