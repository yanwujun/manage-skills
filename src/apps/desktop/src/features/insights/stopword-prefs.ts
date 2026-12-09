import { joinPath } from '@manage-skills/core';
import { appPaths, readTextFile, writeTextFileAtomic } from '../../api/fs';
import { normalizeStopwords } from './terms';

const FILE_NAME = 'insight-stopwords.json';

/** 读取用户忽略的主题词；文件不存在或损坏时按空列表处理。 */
export async function loadIgnoredStopwords(): Promise<string[]> {
  try {
    const paths = await appPaths();
    const raw = await readTextFile(joinPath(paths.manageSkillsDir, FILE_NAME));
    const parsed: unknown = JSON.parse(raw);
    const list = Array.isArray(parsed)
      ? parsed
      : (parsed as { ignored?: unknown }).ignored;
    return normalizeStopwords(list);
  } catch {
    return [];
  }
}

/** 写回忽略列表；失败由调用方提示（演示模式不支持写文件）。 */
export async function saveIgnoredStopwords(words: string[]): Promise<void> {
  const paths = await appPaths();
  await writeTextFileAtomic(
    joinPath(paths.manageSkillsDir, FILE_NAME),
    JSON.stringify({ ignored: words }, null, 2),
  );
}