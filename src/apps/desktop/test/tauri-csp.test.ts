import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

const configUrl = new URL('../src-tauri/tauri.conf.json', import.meta.url);

async function securityConfig(): Promise<Record<string, string>> {
  const raw = await readFile(configUrl, 'utf8');
  return JSON.parse(raw).app.security as Record<string, string>;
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

  it('生产与开发 CSP 的 connect-src 允许本机明文端点（含 IPv6 回环）', async () => {
    const security = await securityConfig();
    for (const key of ['csp', 'devCsp']) {
      const policy = security[key] ?? '';
      const connectSrc = /connect-src([^;]*)/.exec(policy)?.[1] ?? '';
      for (const source of ['https:', 'http://localhost:*', 'http://127.0.0.1:*', 'http://[::1]:*']) {
        expect(connectSrc).toContain(source);
      }
    }
  });
});