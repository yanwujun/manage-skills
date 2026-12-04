import type { HistoryEntry } from '@manage-skills/core';
import { appPaths, readTextFile } from './fs';

export interface HistoryData {
  entries: HistoryEntry[];
  blobsDir: string;
}

/** 读取版本历史与快照目录；历史文件不存在时返回空列表，不报错。 */
export async function loadHistoryData(): Promise<HistoryData> {
  const paths = await appPaths();
  const blobsDir = `${paths.manageSkillsDir.replace(/[\\/]+$/, '')}/blobs`;
  try {
    const text = await readTextFile(paths.history);
    const entries = text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => JSON.parse(line) as HistoryEntry);
    return { entries, blobsDir };
  } catch {
    return { entries: [], blobsDir };
  }
}

/** 按内容 hash 读取快照全文；缺失时返回空字符串。 */
export async function readSnapshot(blobsDir: string, hash: string): Promise<string> {
  try {
    return await readTextFile(`${blobsDir}/${hash}.md`);
  } catch {
    return '';
  }
}