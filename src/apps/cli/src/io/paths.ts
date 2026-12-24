import { hubCacheKey, isRemoteHub, joinPath } from '@manage-skills/core';

export function manageSkillsDir(home: string): string {
  return joinPath(home, '.manage-skills');
}

export function indexPath(home: string): string {
  return joinPath(home, '.manage-skills', 'index.json');
}

export function configPath(home: string): string {
  return joinPath(home, '.manage-skills', 'config.json');
}

export function auditSuppressionsPath(home: string): string {
  return joinPath(home, '.manage-skills', 'audit-suppressions.json');
}

export function translationsPath(home: string): string {
  return joinPath(home, '.manage-skills', 'translations.json');
}

export function historyPath(home: string): string {
  return joinPath(home, '.manage-skills', 'history.jsonl');
}

export function blobsDir(home: string): string {
  return joinPath(home, '.manage-skills', 'blobs');
}

export function evalResultsDir(home: string): string {
  return joinPath(home, '.manage-skills', 'evals', 'results');
}

/**
 * hub 缓存根目录；传入远程 hub 地址时按归一化 URL 派生独立子目录。
 * 本地 hub 路径不进入远程缓存目录（调用方应直接只读访问）。
 */
export function hubCacheDir(home: string, hub?: string): string {
  const base = joinPath(home, '.manage-skills', 'cache', 'hub');
  if (!hub || !isRemoteHub(hub)) return base;
  return joinPath(base, hubCacheKey(hub));
}

export function sourcesCacheDir(home: string): string {
  return joinPath(home, '.manage-skills', 'cache', 'sources');
}

export function sourceCacheDir(home: string, sourceId: string): string {
  return joinPath(sourcesCacheDir(home), sourceId);
}

export function sourcesStatePath(home: string): string {
  return joinPath(home, '.manage-skills', 'sources-state.json');
}

export function targetRootDir(home: string): string {
  return joinPath(home, '.manage-skills', 'target');
}

export function promotionsPath(home: string): string {
  return joinPath(home, '.manage-skills', 'promotions.json');
}

export function vectorsDir(home: string): string {
  return joinPath(home, '.manage-skills', 'vectors');
}

export function plansDir(home: string): string {
  return joinPath(home, '.manage-skills', 'plans');
}

export function planPath(home: string, id: string): string {
  return joinPath(home, '.manage-skills', 'plans', `${id}.json`);
}

export function backupsDir(home: string): string {
  return joinPath(home, '.manage-skills', 'backups');
}