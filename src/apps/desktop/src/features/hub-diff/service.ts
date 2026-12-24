import {
  buildHubDiff,
  renderHubDiffJson,
  renderHubDiffMarkdown,
  type HubDiffReport,
  type SkillRecord,
} from '@manage-skills/core';
import { createDesktopFs } from '../../api/adapter';
import { appPaths, createDir, pickHubDir, writeTextFileAtomic } from '../../api/fs';

/** 通过 Rust 原生目录选择器授权本地 hub 目录并返回规范化路径（取消返回 null）。 */
export async function chooseHubDir(): Promise<string | null> {
  return pickHubDir();
}

export async function runHubDiff(
  hubRoot: string,
  skills: SkillRecord[],
  full: boolean,
): Promise<HubDiffReport> {
  return buildHubDiff(createDesktopFs(), hubRoot, skills, { full });
}

export function reportText(report: HubDiffReport, format: 'md' | 'json'): string {
  return format === 'md' ? renderHubDiffMarkdown(report) : renderHubDiffJson(report);
}

/** 报告写入 ~/.manage-skills/reports/，返回完整路径（该目录已在写授权范围内）。 */
export async function exportReport(report: HubDiffReport, format: 'md' | 'json'): Promise<string> {
  const paths = await appPaths();
  const dir = `${paths.manageSkillsDir.replace(/[\\/]+$/, '')}/reports`;
  await createDir(dir);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = `${dir}/hub-diff-${stamp}.${format}`;
  await writeTextFileAtomic(file, reportText(report, format));
  return file;
}