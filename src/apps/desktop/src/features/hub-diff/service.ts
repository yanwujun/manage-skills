import { open } from '@tauri-apps/plugin-dialog';
import {
  buildHubDiff,
  renderHubDiffJson,
  renderHubDiffMarkdown,
  type HubDiffReport,
  type SkillRecord,
} from '@manage-skills/core';
import { createDesktopFs } from '../../api/adapter';
import { appPaths, createDir, grantHubDir, writeTextFileAtomic } from '../../api/fs';

/** 选择本地 hub 目录并授予本次会话只读权限。 */
export async function chooseHubDir(): Promise<string | null> {
  const selected = await open({ directory: true, multiple: false });
  if (typeof selected !== 'string') return null;
  await grantHubDir(selected);
  return selected;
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