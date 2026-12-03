import { describe, expect, it } from 'vitest';
import {
  beginCheck,
  beginDownload,
  beginInstall,
  failUpdate,
  finishInstall,
  initialUpdateState,
  reportProgress,
  resetUpdate,
  resolveCheck,
} from '../src/features/update/state';

const available = { version: '0.2.0', notes: '修复若干问题', publishedAt: '2026-12-03T00:00:00Z' };

describe('更新状态机', () => {
  it('初始为 idle，开发模式可标记禁用', () => {
    expect(initialUpdateState('0.1.0')).toMatchObject({
      phase: 'idle',
      currentVersion: '0.1.0',
      disabled: false,
      update: null,
    });
    expect(initialUpdateState('0.1.0', { disabled: true, disabledReason: '开发模式' })).toMatchObject({
      disabled: true,
      disabledReason: '开发模式',
    });
  });

  it('检查到新版本进入 available', () => {
    const next = resolveCheck(beginCheck(initialUpdateState('0.1.0')), {
      kind: 'available',
      update: available,
    });
    expect(next.phase).toBe('available');
    expect(next.update).toEqual(available);
  });

  it('检查到最新版本进入 up-to-date', () => {
    const next = resolveCheck(beginCheck(initialUpdateState('0.1.0')), { kind: 'up-to-date' });
    expect(next.phase).toBe('up-to-date');
  });

  it('检查结果标记禁用时回到 idle 并记录原因', () => {
    const next = resolveCheck(beginCheck(initialUpdateState('0.1.0')), {
      kind: 'disabled',
      reason: '开发模式不检查更新',
    });
    expect(next).toMatchObject({ phase: 'idle', disabled: true, disabledReason: '开发模式不检查更新' });
  });

  it('禁用状态下 beginCheck 不改变状态', () => {
    const state = initialUpdateState('0.1.0', { disabled: true, disabledReason: '开发模式' });
    expect(beginCheck(state)).toBe(state);
  });

  it('非 checking 阶段忽略检查结果', () => {
    const state = initialUpdateState('0.1.0');
    expect(resolveCheck(state, { kind: 'up-to-date' })).toBe(state);
  });

  it('只在 available 阶段可开始下载', () => {
    const idle = initialUpdateState('0.1.0');
    expect(beginDownload(idle)).toBe(idle);
    const avail = resolveCheck(beginCheck(idle), { kind: 'available', update: available });
    expect(beginDownload(avail).phase).toBe('downloading');
  });

  it('下载进度只接受 downloading 阶段并做边界处理', () => {
    const idle = initialUpdateState('0.1.0');
    expect(reportProgress(idle, 10, 100)).toBe(idle);

    const downloading = beginDownload(
      resolveCheck(beginCheck(idle), { kind: 'available', update: available }),
    );
    expect(reportProgress(downloading, 40, 100).progress).toEqual({ downloaded: 40, total: 100 });
    expect(reportProgress(downloading, -5, 100).progress).toEqual({ downloaded: 0, total: 100 });
    expect(reportProgress(downloading, 150, 100).progress).toEqual({ downloaded: 100, total: 100 });
    expect(reportProgress(downloading, 40, null).progress).toEqual({ downloaded: 40, total: null });
    expect(reportProgress(downloading, 40, 0).progress).toEqual({ downloaded: 40, total: null });
  });

  it('下载后进入安装，安装完成后 done', () => {
    const downloading = beginDownload(
      resolveCheck(beginCheck(initialUpdateState('0.1.0')), { kind: 'available', update: available }),
    );
    const installing = beginInstall(downloading);
    expect(installing.phase).toBe('installing');
    expect(finishInstall(installing).phase).toBe('done');
  });

  it('安装阶段只能由 downloading 进入', () => {
    const idle = initialUpdateState('0.1.0');
    expect(beginInstall(idle)).toBe(idle);
    const avail = resolveCheck(beginCheck(idle), { kind: 'available', update: available });
    expect(beginInstall(avail)).toBe(avail);
  });

  it('failUpdate 记录错误且只在进行中生效', () => {
    const idle = initialUpdateState('0.1.0');
    expect(failUpdate(idle, 'x')).toBe(idle);

    const checking = beginCheck(idle);
    expect(failUpdate(checking, '网络错误')).toMatchObject({ phase: 'error', error: '网络错误' });

    const downloading = beginDownload(
      resolveCheck(beginCheck(idle), { kind: 'available', update: available }),
    );
    expect(failUpdate(downloading, '下载失败').phase).toBe('error');

    const installing = beginInstall(downloading);
    expect(failUpdate(installing, '安装失败').phase).toBe('error');
  });

  it('resetUpdate 回到 idle 并保留版本与禁用信息', () => {
    const disabled = initialUpdateState('0.1.0', { disabled: true, disabledReason: '开发模式' });
    const errored = failUpdate(beginCheck(initialUpdateState('0.1.0')), '失败');
    expect(resetUpdate(errored)).toMatchObject({ phase: 'idle', error: null, currentVersion: '0.1.0' });
    expect(resetUpdate(disabled)).toMatchObject({ disabled: true, disabledReason: '开发模式' });
  });
});