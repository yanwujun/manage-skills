import { joinPath } from '@manage-skills/core';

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

export function hubCacheDir(home: string): string {
  return joinPath(home, '.manage-skills', 'cache', 'hub');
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