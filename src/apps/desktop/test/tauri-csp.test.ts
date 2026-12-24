import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

const configUrl = new URL('../src-tauri/tauri.conf.json', import.meta.url);
const capabilityUrl = new URL('../src-tauri/capabilities/default.json', import.meta.url);

async function securityConfig(): Promise<Record<string, string>> {
  const raw = await readFile(configUrl, 'utf8');
  return JSON.parse(raw).app.security as Record<string, string>;
}

function connectSrcOf(policy: string): string {
  return /connect-src([^;]*)/.exec(policy)?.[1] ?? '';
}

describe('桌面端 CSP', () => {
  it('生产与开发 CSP 都允许本机模型所需的 wasm 与 blob 模块', async () => {
    const security = await securityConfig();
    for (const key of ['csp', 'devCsp']) {
      const policy = security[key] ?? '';
      expect(policy).toMatch(/script-src[^;]*'wasm-unsafe-eval'[^;]*blob:/);
      expect(policy).toMatch(/worker-src[^;]*blob:/);
    }
  });

  it('生产与开发 CSP 的 connect-src 允许自身、IPC 与本机回环地址', async () => {
    const security = await securityConfig();
    for (const key of ['csp', 'devCsp']) {
      const policy = security[key] ?? '';
      const connectSrc = connectSrcOf(policy);
      for (const source of [
        "'self'",
        'ipc:',
        'http://ipc.localhost',
        'http://localhost:*',
        'http://127.0.0.1:*',
        'http://[::1]:*',
      ]) {
        expect(connectSrc).toContain(source);
      }
    }
  });

  it('生产与开发 CSP 的 connect-src 均不包含任意 https 远程来源', async () => {
    const security = await securityConfig();
    for (const key of ['csp', 'devCsp']) {
      const connectSrc = connectSrcOf(security[key] ?? '');
      const sources = connectSrc.trim().split(/\s+/);
      expect(sources).not.toContain('https:');
      expect(connectSrc).not.toContain('https:');
      expect(sources).not.toContain('wss:');
    }
  });

  it('开发 CSP 额外保留本地 Vite 开发地址', async () => {
    const security = await securityConfig();
    const connectSrc = connectSrcOf(security['devCsp'] ?? '');
    expect(connectSrc).toContain('ws://localhost:1420');
    expect(connectSrc).toContain('http://localhost:1420');
  });
});

describe('桌面端 capability 最小权限', () => {
  it('仅声明实际调用的 updater 与 process 权限', async () => {
    const raw = await readFile(capabilityUrl, 'utf8');
    const capability = JSON.parse(raw) as {
      identifier: string;
      windows: string[];
      permissions: string[];
    };
    expect(capability.identifier).toBe('default');
    expect(capability.windows).toEqual(['main']);
    expect(capability.permissions).toEqual([
      'updater:allow-check',
      'updater:allow-download-and-install',
      'process:allow-restart',
    ]);
    expect(capability.permissions.some((item) => item.startsWith('dialog:'))).toBe(false);
    expect(capability.permissions).not.toContain('core:default');
  });
});
