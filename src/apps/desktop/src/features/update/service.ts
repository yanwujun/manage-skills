/** 更新服务：包装 Tauri updater / process 插件，隔离插件细节并翻译错误。 */

import type { AvailableUpdate } from './state';

export type DownloadEvent =
  | { event: 'Started'; data: { contentLength?: number } }
  | { event: 'Progress'; data: { chunkLength: number } }
  | { event: 'Finished' };

export interface UpdateHandle {
  version: string;
  body?: string | null;
  date?: string | null;
  downloadAndInstall(onEvent: (event: DownloadEvent) => void): Promise<void>;
}

export interface UpdateClient {
  check(): Promise<UpdateHandle | null>;
  relaunch(): Promise<void>;
}

export type CheckResult =
  | { kind: 'up-to-date' }
  | { kind: 'disabled'; reason: string }
  | { kind: 'available'; info: AvailableUpdate; handle: UpdateHandle };

export interface DownloadCallbacks {
  onProgress(downloaded: number, total: number | null): void;
  onInstallStart(): void;
}

/** 404 表示远端还没有任何发布版本，按「无更新」处理。 */
export function isNoReleaseError(message: string): boolean {
  return /\b404\b/.test(message) || message.includes('status code 404');
}

/** 把插件抛出的英文错误翻译为可读中文。 */
export function translateUpdateError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const lower = message.toLowerCase();
  if (/signature|verify|verification/.test(lower)) {
    return '更新包签名校验失败，已拒绝安装';
  }
  if (/permission|denied|access is denied/.test(lower)) {
    return '启动安装程序失败：权限被拒绝';
  }
  if (/network|dns|connect|timed? ?out|request|fetch|http/.test(lower)) {
    return '无法连接更新服务器，请检查网络后重试';
  }
  return `更新失败：${message}`;
}

/** 检查更新；开发模式直接返回不可用。 */
export async function checkForUpdate(
  client: UpdateClient,
  options: { devMode: boolean },
): Promise<CheckResult> {
  if (options.devMode) {
    return { kind: 'disabled', reason: '开发模式不检查更新' };
  }
  try {
    const handle = await client.check();
    if (!handle) return { kind: 'up-to-date' };
    return {
      kind: 'available',
      info: {
        version: handle.version,
        notes: handle.body ?? null,
        publishedAt: handle.date ?? null,
      },
      handle,
    };
  } catch (error) {
    if (isNoReleaseError(error instanceof Error ? error.message : String(error))) {
      return { kind: 'up-to-date' };
    }
    throw new Error(translateUpdateError(error));
  }
}

/** 下载并安装；失败时抛出已翻译的错误。安装完成后尝试重启应用。 */
export async function downloadAndInstallUpdate(
  client: UpdateClient,
  handle: UpdateHandle,
  callbacks: DownloadCallbacks,
): Promise<void> {
  let downloaded = 0;
  let total: number | null = null;
  try {
    await handle.downloadAndInstall((event) => {
      if (event.event === 'Started') {
        total = event.data.contentLength ?? null;
        callbacks.onProgress(downloaded, total);
      } else if (event.event === 'Progress') {
        downloaded += event.data.chunkLength;
        callbacks.onProgress(downloaded, total);
      } else {
        callbacks.onInstallStart();
      }
    });
  } catch (error) {
    throw new Error(translateUpdateError(error));
  }
  try {
    await client.relaunch();
  } catch {
    // 安装已完成；重启失败不视为更新失败，用户可手动启动。
  }
}

/** 读取真实 Tauri 插件；动态导入避免测试环境加载 Tauri 运行时。 */
export async function createTauriUpdateClient(): Promise<UpdateClient> {
  const [{ check }, { relaunch }] = await Promise.all([
    import('@tauri-apps/plugin-updater'),
    import('@tauri-apps/plugin-process'),
  ]);
  return {
    check: async () => check(),
    relaunch,
  };
}