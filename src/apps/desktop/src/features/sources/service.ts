import {
  buildSourceRecords,
  buildSourceReview,
  ensureTargetRepo,
  getSourceState,
  getSourcesConfig,
  getTargetRepoConfig,
  isValidGitUrl,
  joinPath,
  loadConfig,
  loadSourcesState,
  markSkillsReviewed,
  markSourceRemoved,
  promoteSkill,
  removeSourceState,
  replaceSourceRecords,
  scanSourceRepo,
  sourceIdFor,
  updateSourceState,
  updateSourcesConfig,
  updateTargetRepoConfig,
  type PromotionResult,
  type SkillRecord,
  type SourceConfig,
  type SourcePullState,
  type SourceReviewChange,
  type SourcesStateFile,
  type TargetRepoConfig,
} from '@manage-skills/core';
import { appPaths, copyDir, type AppPaths } from '../../api/fs';
import { createDesktopFs } from '../../api/adapter';
import { desktopGitRunner } from '../../api/git';

export interface SourceContext {
  paths: AppPaths;
  fs: ReturnType<typeof createDesktopFs>;
  configPath: string;
  statePath: string;
  indexPath: string;
  sources: SourceConfig[];
  state: SourcesStateFile;
}

export interface SourceSummary {
  id: string;
  url: string;
  cacheDir: string;
  head: string;
  skills: number;
  totalFound: number;
  truncated: number;
  license: string | null;
  warnings: string[];
  state: SourcePullState | null;
}

async function context(): Promise<SourceContext> {
  const paths = await appPaths();
  const fs = createDesktopFs();
  const loaded = await loadConfig(fs, paths.config);
  if (loaded.error) throw new Error(loaded.error);
  const state = await loadSourcesState(fs, joinPath(paths.manageSkillsDir, 'sources-state.json'));
  if (state.error) throw new Error(state.error);
  return {
    paths,
    fs,
    configPath: paths.config,
    statePath: joinPath(paths.manageSkillsDir, 'sources-state.json'),
    indexPath: paths.index,
    sources: getSourcesConfig(loaded.config),
    state: state.state,
  };
}

export async function loadSourceContext(): Promise<SourceContext> {
  return context();
}

/** 桌面端 git 地址校验：拒绝 file://，不合法时抛中文错误。 */
export function assertDesktopGitUrl(url: string): void {
  if (!isValidGitUrl(url, { allowFile: false })) {
    throw new Error(`不是合法的 git 地址：${url}`);
  }
}

/** 保存目标仓库配置；桌面端拒绝 file://，校验不通过时不写 config.json。 */
export async function saveTargetRepo(
  url: string,
  localPath?: string,
): Promise<TargetRepoConfig> {
  const normalized = url.trim();
  assertDesktopGitUrl(normalized);
  const ctx = await context();
  const saved = await updateTargetRepoConfig(ctx.fs, ctx.configPath, {
    url: normalized,
    ...(localPath?.trim() ? { localPath: localPath.trim() } : {}),
  });
  if (!saved) throw new Error(`不是合法的 git 地址：${normalized}`);
  return saved;
}

export function sourceCacheDir(ctx: SourceContext, sourceId: string): string {
  return joinPath(ctx.paths.manageSkillsDir, 'cache', 'sources', sourceId);
}

async function ensureCache(ctx: SourceContext, source: SourceConfig, id: string): Promise<string> {
  assertDesktopGitUrl(source.url);
  const cacheDir = sourceCacheDir(ctx, id);
  const stat = await ctx.fs.stat(cacheDir);
  if (stat?.isDirectory) {
    await desktopGitRunner.pull(cacheDir);
  } else {
    await desktopGitRunner.clone(source.url, cacheDir);
  }
  return cacheDir;
}

export async function scanSource(
  ctx: SourceContext,
  source: SourceConfig,
  id: string,
  cacheDir: string,
): Promise<SourceSummary> {
  const head = await desktopGitRunner.head(cacheDir);
  const scan = await scanSourceRepo(ctx.fs, cacheDir, { maxSkills: source.maxSkills ?? 1000 });
  return {
    id,
    url: source.url,
    cacheDir,
    head,
    skills: scan.skills.length,
    totalFound: scan.totalFound,
    truncated: scan.truncated,
    license: scan.license,
    warnings: scan.warnings,
    state: ctx.state.sources[id] ?? null,
  };
}

/** 添加源并拉取；未确认时只更新 pending，不写索引。 */
export async function addSource(url: string, label?: string): Promise<SourceSummary> {
  const normalized = url.trim();
  assertDesktopGitUrl(normalized);
  const ctx = await context();
  const id = sourceIdFor(normalized);
  const existing = ctx.sources.find((item) => sourceIdFor(item.url, item.id) === id);
  const source: SourceConfig = { ...(existing ?? {}), id, url: normalized, ...(label ? { label } : {}) };
  if (!existing) {
    await updateSourcesConfig(ctx.fs, ctx.configPath, [...ctx.sources, source]);
  }
  const cacheDir = await ensureCache(ctx, source, id);
  const summary = await scanSource(ctx, source, id, cacheDir);
  const state = await updateSourceState(ctx.fs, ctx.statePath, id, {
    confirmed: summary.state?.confirmed ?? false,
    headCommit: summary.head,
    error: null,
    pending: { skillCount: summary.skills, license: summary.license },
  });
  return { ...summary, state };
}

async function entriesOf(ctx: SourceContext, source: SourceConfig, cacheDir: string) {
  return scanSourceRepo(ctx.fs, cacheDir, { maxSkills: source.maxSkills ?? 1000 });
}

/** 首次接入确认：全仓 TOFU 审阅，写入索引。 */
export async function confirmImport(id: string): Promise<SkillRecord[]> {
  const ctx = await context();
  const source = ctx.sources.find((item) => sourceIdFor(item.url, item.id) === id);
  if (!source) throw new Error(`配置中找不到源：${id}`);
  const cacheDir = sourceCacheDir(ctx, id);
  const stat = await ctx.fs.stat(cacheDir);
  if (!stat?.isDirectory) throw new Error('源缓存不存在，请先拉取');
  const head = await desktopGitRunner.head(cacheDir);
  const scan = await entriesOf(ctx, source, cacheDir);
  const updates: Record<string, { hash: string; reviewedCommit: string }> = {};
  for (const entry of scan.skills) {
    updates[entry.relativeDir] = { hash: entry.hash, reviewedCommit: head };
  }
  const state = await markSkillsReviewed(ctx.fs, ctx.statePath, id, updates);
  const confirmed = await updateSourceState(ctx.fs, ctx.statePath, id, {
    confirmed: true,
    headCommit: head,
    lastSuccessAt: new Date().toISOString(),
    error: null,
    pending: { skillCount: scan.skills.length, license: scan.license },
  });
  const records = buildSourceRecords(
    { id, url: source.url, label: source.label },
    cacheDir,
    scan.skills,
    scan.license,
    confirmed ?? state,
  );
  return (await replaceSourceRecords(ctx.fs, ctx.indexPath, id, records)).skills;
}

export interface PullOutcome {
  id: string;
  ok: boolean;
  skills: number;
  updated: boolean;
  error?: string;
}

/** 拉取单个源；已确认的源同步更新索引。 */
export async function pullSource(source: SourceConfig): Promise<PullOutcome> {
  const ctx = await context();
  const id = sourceIdFor(source.url, source.id);
  try {
    const cacheDir = await ensureCache(ctx, source, id);
    const scan = await entriesOf(ctx, source, cacheDir);
    const head = await desktopGitRunner.head(cacheDir);
    const previous = ctx.state.sources[id];
    const state = await updateSourceState(ctx.fs, ctx.statePath, id, {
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
      await replaceSourceRecords(ctx.fs, ctx.indexPath, id, records);
    }
    return { id, ok: true, skills: scan.skills.length, updated: state.confirmed };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await updateSourceState(ctx.fs, ctx.statePath, id, { error: message }).catch(() => undefined);
    return { id, ok: false, skills: 0, updated: false, error: message };
  }
}

/** 拉取到期源；force=true 时忽略 24 小时计时。 */
export async function pullDueSources(force = false): Promise<PullOutcome[]> {
  const ctx = await context();
  const now = Date.now();
  const due = ctx.sources.filter((source) => {
    if (source.enabled === false) return false;
    if (force) return true;
    const state = ctx.state.sources[sourceIdFor(source.url, source.id)];
    if (!state?.lastSuccessAt) return true;
    const last = Date.parse(state.lastSuccessAt);
    return !Number.isFinite(last) || now - last >= 24 * 60 * 60 * 1000;
  });
  const outcomes: PullOutcome[] = [];
  for (const source of due) outcomes.push(await pullSource(source));
  return outcomes;
}

export async function removeSource(id: string): Promise<void> {
  const ctx = await context();
  const next = ctx.sources.filter((item) => sourceIdFor(item.url, item.id) !== id);
  if (next.length === ctx.sources.length) throw new Error(`配置中找不到源：${id}`);
  await updateSourcesConfig(ctx.fs, ctx.configPath, next);
  await removeSourceState(ctx.fs, ctx.statePath, id);
  await markSourceRemoved(ctx.fs, ctx.indexPath, id);
}

export interface ReviewData {
  id: string;
  head: string;
  changes: SourceReviewChange[];
  source: SourceConfig;
  cacheDir: string;
}

export async function loadReview(id: string): Promise<ReviewData> {
  const ctx = await context();
  const source = ctx.sources.find((item) => sourceIdFor(item.url, item.id) === id);
  if (!source) throw new Error(`配置中找不到源：${id}`);
  const state = ctx.state.sources[id];
  if (!state?.confirmed) throw new Error(`源未接入：${id}`);
  const cacheDir = sourceCacheDir(ctx, id);
  const stat = await ctx.fs.stat(cacheDir);
  if (!stat?.isDirectory) throw new Error('源缓存不存在，请先拉取');
  const head = await desktopGitRunner.head(cacheDir);
  const scan = await entriesOf(ctx, source, cacheDir);
  const changes = await buildSourceReview(ctx.fs, desktopGitRunner, cacheDir, scan.skills, state, head);
  return { id, head, changes, source, cacheDir };
}

export async function confirmReview(id: string, skip: string[]): Promise<SkillRecord[]> {
  const ctx = await context();
  const source = ctx.sources.find((item) => sourceIdFor(item.url, item.id) === id);
  if (!source) throw new Error(`配置中找不到源：${id}`);
  const cacheDir = sourceCacheDir(ctx, id);
  const head = await desktopGitRunner.head(cacheDir);
  const scan = await entriesOf(ctx, source, cacheDir);
  const state = ctx.state.sources[id];
  const changes = await buildSourceReview(ctx.fs, desktopGitRunner, cacheDir, scan.skills, state, head);
  const skipped = new Set(skip);
  const updates: Record<string, { hash: string; reviewedCommit: string }> = {};
  const removed: string[] = [];
  for (const change of changes) {
    if (skipped.has(change.relativeDir)) continue;
    if (change.change === 'deleted') removed.push(change.relativeDir);
    else if (change.currentHash) {
      updates[change.relativeDir] = { hash: change.currentHash, reviewedCommit: head };
    }
  }
  const next = await markSkillsReviewed(ctx.fs, ctx.statePath, id, updates, removed);
  const records = buildSourceRecords(
    { id, url: source.url, label: source.label },
    cacheDir,
    scan.skills,
    scan.license,
    next,
  );
  return (await replaceSourceRecords(ctx.fs, ctx.indexPath, id, records)).skills;
}

export async function sourceStateOf(id: string): Promise<SourcePullState | null> {
  const ctx = await context();
  return getSourceState(ctx.fs, ctx.statePath, id);
}

/** 桌面上是否已配置目标权威仓库；用于决定「提升到 hub」是否展示。 */
export async function hasTargetRepo(): Promise<boolean> {
  try {
    const ctx = await context();
    const loaded = await loadConfig(ctx.fs, ctx.configPath);
    if (loaded.error) return false;
    return Boolean(getTargetRepoConfig(loaded.config));
  } catch {
    return false;
  }
}

/** 桌面端提升：目标 clone 解析 + 受控 copy_dir，不 commit / push。 */
export async function promoteSkillToHub(record: SkillRecord): Promise<{
  result: PromotionResult;
  root: string;
  dirty: number | null;
}> {
  const ctx = await context();
  const loaded = await loadConfig(ctx.fs, ctx.configPath);
  if (loaded.error) throw new Error(loaded.error);
  const targetRepo = getTargetRepoConfig(loaded.config);
  if (!targetRepo) throw new Error('尚未配置目标仓库，请先在设置中填写');
  assertDesktopGitUrl(targetRepo.url);
  const resolved = await ensureTargetRepo(ctx.fs, desktopGitRunner, targetRepo, ctx.paths.home);
  const result = await promoteSkill({
    record,
    targetRoot: resolved.root,
    ledgerPath: joinPath(ctx.paths.manageSkillsDir, 'promotions.json'),
    fs: ctx.fs,
    host: {
      copySkillDir: async (fromDir, toDir, options) => {
        await copyDir(fromDir, toDir, options.replace);
      },
    },
    caseInsensitive: true,
  });
  const status = await desktopGitRunner.status?.(resolved.root).catch(() => null);
  return { result, root: resolved.root, dirty: status?.dirty ?? null };
}