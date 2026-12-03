import { describe, expect, it, vi } from 'vitest';
import {
  checkForUpdate,
  downloadAndInstallUpdate,
  isNoReleaseError,
  translateUpdateError,
  type DownloadEvent,
  type UpdateClient,
  type UpdateHandle,
} from '../src/features/update/service';

function handle(events: DownloadEvent[], error?: Error): UpdateHandle {
  return {
    version: '0.2.0',
    body: '修复若干问题',
    date: '2026-12-03T00:00:00Z',
    downloadAndInstall: async (onEvent) => {
      for (const item of events) onEvent(item);
      if (error) throw error;
    },
  };
}

function client(check: () => Promise<UpdateHandle | null>, relaunch = vi.fn(async () => {})): UpdateClient {
  return { check, relaunch };
}

describe('更新服务', () => {
  it('开发模式不检查更新', async () => {
    const result = await checkForUpdate(client(async () => null), { devMode: true });
    expect(result).toEqual({ kind: 'disabled', reason: '开发模式不检查更新' });
  });

  it('无新版本返回 up-to-date', async () => {
    const result = await checkForUpdate(client(async () => null), { devMode: false });
    expect(result).toEqual({ kind: 'up-to-date' });
  });

  it('有新版本返回版本信息与句柄', async () => {
    const update = handle([]);
    const result = await checkForUpdate(client(async () => update), { devMode: false });
    expect(result).toMatchObject({
      kind: 'available',
      info: {
        version: '0.2.0',
        notes: '修复若干问题',
        publishedAt: '2026-12-03T00:00:00Z',
      },
    });
  });

  it('404 视为尚无发布版本', async () => {
    const result = await checkForUpdate(
      client(async () => {
        throw new Error('Could not fetch update: status code 404');
      }),
      { devMode: false },
    );
    expect(result).toEqual({ kind: 'up-to-date' });
    expect(isNoReleaseError('status code 404')).toBe(true);
  });

  it('检查失败翻译为可读错误', async () => {
    await expect(
      checkForUpdate(
        client(async () => {
          throw new Error('network error: connect ECONNREFUSED');
        }),
        { devMode: false },
      ),
    ).rejects.toThrow('无法连接更新服务器，请检查网络后重试');
  });

  it('下载事件累积进度并进入安装', async () => {
    const clientStub = client(async () => null);
    const onProgress = vi.fn();
    const onInstallStart = vi.fn();
    await downloadAndInstallUpdate(
      clientStub,
      handle([
        { event: 'Started', data: { contentLength: 100 } },
        { event: 'Progress', data: { chunkLength: 40 } },
        { event: 'Progress', data: { chunkLength: 60 } },
        { event: 'Finished' },
      ]),
      { onProgress, onInstallStart },
    );
    expect(onProgress.mock.calls).toEqual([
      [0, 100],
      [40, 100],
      [100, 100],
    ]);
    expect(onInstallStart).toHaveBeenCalledTimes(1);
    expect(clientStub.relaunch).toHaveBeenCalledTimes(1);
  });

  it('下载失败翻译签名错误', async () => {
    await expect(
      downloadAndInstallUpdate(
        client(async () => null),
        handle([], new Error('signature verification failed')),
        { onProgress: vi.fn(), onInstallStart: vi.fn() },
      ),
    ).rejects.toThrow('更新包签名校验失败，已拒绝安装');
  });

  it('安装失败翻译权限错误', async () => {
    await expect(
      downloadAndInstallUpdate(
        client(async () => null),
        handle([], new Error('permission denied while launching installer')),
        { onProgress: vi.fn(), onInstallStart: vi.fn() },
      ),
    ).rejects.toThrow('启动安装程序失败：权限被拒绝');
  });

  it('未知错误兜底为通用文案', () => {
    expect(translateUpdateError(new Error('boom'))).toBe('更新失败：boom');
  });

  it('重启失败不影响安装成功', async () => {
    const relaunch = vi.fn(async () => {
      throw new Error('relaunch failed');
    });
    await expect(
      downloadAndInstallUpdate(client(async () => null, relaunch), handle([]), {
        onProgress: vi.fn(),
        onInstallStart: vi.fn(),
      }),
    ).resolves.toBeUndefined();
  });
});