import {
  joinPath,
  loadAuditSuppressions,
  saveAuditSuppressions,
  type AuditSuppressionEntry,
} from '@manage-skills/core';
import { createDesktopFs } from '../../api/adapter';
import { appPaths } from '../../api/fs';
import { useUiStore } from '../../store';

/**
 * 与 CLI 共享的审计抑制表（~/.manage-skills/audit-suppressions.json）同步层。
 * - 启动时载入；载入失败（文件损坏）时保持只读，避免覆盖用户文件；
 * - 写回串行执行，避免快速连续操作时较早的写入覆盖较晚的写入。
 */

/** 最近一次确认与磁盘一致的抑制表；null 表示尚未成功载入（自动写回关闭）。 */
let persisted: AuditSuppressionEntry[] | null = null;
let writeChain: Promise<void> = Promise.resolve();
let resolvedPath = '';

async function suppressionsPath(): Promise<string> {
  if (resolvedPath) return resolvedPath;
  const paths = await appPaths();
  resolvedPath = joinPath(paths.manageSkillsDir, 'audit-suppressions.json');
  return resolvedPath;
}

/** 从共享抑制表载入到 store（启动时调用一次）。 */
export async function loadAuditSuppressionsPrefs(): Promise<void> {
  const ui = useUiStore.getState();
  try {
    const loaded = await loadAuditSuppressions(createDesktopFs(), await suppressionsPath());
    if (loaded.error) {
      persisted = null;
      ui.hydrateAuditSuppressions([]);
      ui.setSuppressionsError(`${loaded.error}。已按无抑制处理，且不会写回该文件，请先修复。`);
      return;
    }
    ui.hydrateAuditSuppressions(loaded.entries);
    persisted = useUiStore.getState().auditSuppressions;
    ui.setSuppressionsError('');
  } catch (error) {
    persisted = null;
    ui.hydrateAuditSuppressions([]);
    ui.setSuppressionsError(error instanceof Error ? error.message : String(error));
  }
}

async function persistOnce(): Promise<void> {
  if (!persisted) return;
  const next = useUiStore.getState().auditSuppressions;
  if (next === persisted) return;
  try {
    await saveAuditSuppressions(createDesktopFs(), await suppressionsPath(), next);
    persisted = next;
    useUiStore.getState().setSuppressionsError('');
  } catch (error) {
    useUiStore.getState().setSuppressionsError(error instanceof Error ? error.message : String(error));
  }
}

/** 抑制表变化时自动写回；返回取消订阅函数。 */
export function startAuditSuppressionsAutoSave(): () => void {
  return useUiStore.subscribe((state, prev) => {
    if (state.auditSuppressions === prev.auditSuppressions) return;
    writeChain = writeChain.then(persistOnce, persistOnce);
  });
}

/** 测试使用：等待当前排队的写回完成。 */
export function flushAuditSuppressions(): Promise<void> {
  return writeChain;
}