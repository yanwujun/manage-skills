import {
  getSimilarityPrefs,
  loadConfig,
  updateSimilarityPrefs,
  type SimilarityPrefs,
} from '@manage-skills/core';
import { createDesktopFs } from '../../api/adapter';
import { appPaths } from '../../api/fs';
import { useUiStore } from '../../store';

/**
 * 与 CLI 共享的相似度偏好（config.json.similarity）同步层。
 * - 启动时载入；仅在载入成功后才开启自动写回，配置损坏时保持只读，避免覆盖用户文件；
 * - 写回串行执行，避免快速连续操作时较早的写入覆盖较晚的写入。
 */

/** 最近一次确认与磁盘一致的偏好；null 表示尚未成功载入（自动写回关闭）。 */
let persisted: SimilarityPrefs | null = null;
let writeChain: Promise<void> = Promise.resolve();

function currentPrefs(): SimilarityPrefs {
  const state = useUiStore.getState();
  return getSimilarityPrefs({
    similarity: { ignoredPairs: state.ignoredPairs, showThreshold: state.similarityThreshold },
  });
}

function samePrefs(a: SimilarityPrefs, b: SimilarityPrefs): boolean {
  return (
    a.showThreshold === b.showThreshold &&
    a.ignoredPairs.length === b.ignoredPairs.length &&
    a.ignoredPairs.every((item, index) => item === b.ignoredPairs[index])
  );
}

/** 从共享配置载入偏好到 store（启动时调用一次）。 */
export async function loadSharedPrefs(): Promise<void> {
  const paths = await appPaths();
  const loaded = await loadConfig(createDesktopFs(), paths.config);
  const ui = useUiStore.getState();
  if (loaded.error) {
    persisted = null;
    ui.setPrefsError(`${loaded.error}。已使用默认偏好，且不会写回该文件，请先修复配置。`);
    return;
  }
  const prefs = getSimilarityPrefs(loaded.config);
  persisted = prefs;
  ui.hydratePrefs(prefs);
  ui.setPrefsError('');
}

async function persistOnce(): Promise<void> {
  if (!persisted) return;
  const next = currentPrefs();
  if (samePrefs(next, persisted)) return;
  try {
    const paths = await appPaths();
    persisted = await updateSimilarityPrefs(createDesktopFs(), paths.config, next);
    useUiStore.getState().setPrefsError('');
  } catch (error) {
    useUiStore.getState().setPrefsError(error instanceof Error ? error.message : String(error));
  }
}

/** 偏好变化（忽略对、阈值）时自动写回；返回取消订阅函数。 */
export function startSharedPrefsAutoSave(): () => void {
  return useUiStore.subscribe((state, prev) => {
    if (state.ignoredPairs === prev.ignoredPairs && state.similarityThreshold === prev.similarityThreshold) {
      return;
    }
    writeChain = writeChain.then(persistOnce, persistOnce);
  });
}

/** 测试与设置页使用：等待当前排队的写回完成。 */
export function flushSharedPrefs(): Promise<void> {
  return writeChain;
}
