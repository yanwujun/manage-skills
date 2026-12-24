import { describe, expect, it } from 'vitest';
import {
  decideRemoteSave,
  getPlaintextApiKeyWarning,
  parseEmbeddingEndpoint,
  type DraftEmbeddingState,
  type SavedEmbeddingState,
} from '../src/features/settings/embedding-endpoint';

const savedLocal: SavedEmbeddingState = {
  provider: 'local',
  remoteEnabled: false,
  endpointKey: null,
};

const savedExternalA: SavedEmbeddingState = {
  provider: 'remote',
  remoteEnabled: true,
  endpointKey: 'https://a.example/v1',
};

function draft(baseUrl: string, overrides: Partial<DraftEmbeddingState> = {}): DraftEmbeddingState {
  return { provider: 'remote', baseUrl, remoteEnabled: true, ...overrides };
}

describe('getPlaintextApiKeyWarning', () => {
  it('仅在检测到明文 apiKey 时给出凭据管理器提示', () => {
    expect(getPlaintextApiKeyWarning(false)).toBeNull();
    const warning = getPlaintextApiKeyWarning(true);
    expect(warning).toContain('明文 apiKey');
    expect(warning).toContain('凭据管理器');
    expect(warning).not.toContain('sk-plaintext-secret');
  });
});

describe('parseEmbeddingEndpoint', () => {
  it('接受合法 https 外部端点并生成规范化 key', () => {
    const parsed = parseEmbeddingEndpoint('https://api.example.com/v1');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.endpoint.protocol).toBe('https:');
    expect(parsed.endpoint.hostname).toBe('api.example.com');
    expect(parsed.endpoint.isLocal).toBe(false);
    expect(parsed.endpoint.endpointKey).toBe('https://api.example.com/v1');
  });

  it('拒绝空值、非法 URL、非 http(s) 协议', () => {
    for (const bad of [
      '',
      '   ',
      'not a url',
      'ftp://example.com/v1',
      'file:///etc/passwd',
      'ws://example.com/v1',
    ]) {
      const parsed = parseEmbeddingEndpoint(bad);
      expect(parsed.ok, bad).toBe(false);
    }
  });

  it('拒绝非本机明文 HTTP 与非本机明文 IPv4 伪装', () => {
    for (const bad of [
      'http://example.com/v1',
      'http://127.0.0.1.evil.example/v1',
      'http://localhost.evil.example/v1',
    ]) {
      const parsed = parseEmbeddingEndpoint(bad);
      expect(parsed.ok, bad).toBe(false);
      if (!parsed.ok) expect(parsed.error).toContain('HTTPS');
    }
    expect(parseEmbeddingEndpoint('http://localhost:8080.evil.example/v1').ok).toBe(false);
  });

  it('精确判定本机例外：仅 http 且 hostname 为 localhost/127.0.0.1/::1', () => {
    for (const raw of ['http://localhost:8080/v1', 'http://127.0.0.1/v1', 'http://[::1]:8080/v1']) {
      const parsed = parseEmbeddingEndpoint(raw);
      expect(parsed.ok, raw).toBe(true);
      if (parsed.ok) expect(parsed.endpoint.isLocal, raw).toBe(true);
    }
    const v6 = parseEmbeddingEndpoint('http://[::1]:8080/v1');
    expect(v6.ok && v6.endpoint.hostname).toBe('[::1]');
    expect(v6.ok && v6.endpoint.endpointKey).toBe('http://::1:8080/v1');
  });

  it('伪装本机主机均判为非本机远程端点', () => {
    for (const raw of [
      'https://localhost.evil.example/v1',
      'https://evil.example/?localhost',
      'https://localhost@evil.example/v1',
      'https://127.0.0.1.evil.example/v1',
    ]) {
      const parsed = parseEmbeddingEndpoint(raw);
      expect(parsed.ok, raw).toBe(true);
      if (parsed.ok) expect(parsed.endpoint.isLocal, raw).toBe(false);
    }
  });

  it('https 的 localhost 不属于本机明文例外，按外部端点处理', () => {
    const parsed = parseEmbeddingEndpoint('https://localhost/v1');
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.endpoint.isLocal).toBe(false);
  });

  it('键规范化：大小写、默认端口、尾斜杠、query/hash 忽略', () => {
    const cases: Array<[string, string]> = [
      ['https://A.EXAMPLE.com:443/v1/', 'https://a.example.com/v1'],
      ['https://a.example.com/v1//?x=1#frag', 'https://a.example.com/v1'],
      ['http://LOCALHOST:80/v1/', 'http://localhost/v1'],
      ['http://[::1]:8080/v1/', 'http://::1:8080/v1'],
    ];
    for (const [raw, expected] of cases) {
      const parsed = parseEmbeddingEndpoint(raw);
      expect(parsed.ok, raw).toBe(true);
      if (parsed.ok) expect(parsed.endpoint.endpointKey, raw).toBe(expected);
    }
    const a = parseEmbeddingEndpoint('https://a.example.com/v1');
    const b = parseEmbeddingEndpoint('https://a.example.com/v2');
    const c = parseEmbeddingEndpoint('https://a.example.com:8443/v1');
    expect(a.ok && b.ok && a.endpoint.endpointKey !== b.endpoint.endpointKey).toBe(true);
    expect(a.ok && c.ok && a.endpoint.endpointKey !== c.endpoint.endpointKey).toBe(true);
  });
});

describe('decideRemoteSave', () => {
  it('关闭远程直接保存，不校验 baseUrl', () => {
    expect(decideRemoteSave(savedExternalA, draft('', { provider: 'local' }))).toEqual({ action: 'save' });
    expect(
      decideRemoteSave(savedExternalA, draft('not a url', { remoteEnabled: false })),
    ).toEqual({ action: 'save' });
  });

  it('启用时非法端点返回 error', () => {
    const empty = decideRemoteSave(savedLocal, draft(''));
    expect(empty.action).toBe('error');
    const plainHttp = decideRemoteSave(savedLocal, draft('http://example.com/v1'));
    expect(plainHttp.action).toBe('error');
    if (plainHttp.action === 'error') expect(plainHttp.error).toContain('HTTPS');
    const local = decideRemoteSave(savedLocal, draft('http://127.0.0.1.evil.example/v1'));
    expect(local.action).toBe('error');
  });

  it('本机服务直接保存（包括从外部端点切换回本机）', () => {
    for (const raw of ['http://localhost:8080/v1', 'http://127.0.0.1/v1', 'http://[::1]:8080/v1']) {
      expect(decideRemoteSave(savedLocal, draft(raw))).toEqual({ action: 'save' });
      expect(decideRemoteSave(savedExternalA, draft(raw))).toEqual({ action: 'save' });
    }
  });

  it('外部端点首次启用需要确认', () => {
    expect(decideRemoteSave(savedLocal, draft('https://a.example/v1'))).toEqual({ action: 'confirm' });
    expect(
      decideRemoteSave(
        { provider: 'remote', remoteEnabled: false, endpointKey: 'https://a.example/v1' },
        draft('https://a.example/v1'),
      ),
    ).toEqual({ action: 'confirm' });
  });

  it('已启用外部端点切换为不同端点需要确认', () => {
    expect(decideRemoteSave(savedExternalA, draft('https://b.example/v1'))).toEqual({ action: 'confirm' });
    expect(decideRemoteSave(savedExternalA, draft('https://a.example/v2'))).toEqual({ action: 'confirm' });
    expect(decideRemoteSave(savedExternalA, draft('https://a.example:8443/v1'))).toEqual({ action: 'confirm' });
  });

  it('规范化后相同的端点不重复确认', () => {
    expect(decideRemoteSave(savedExternalA, draft('https://a.example/v1'))).toEqual({ action: 'save' });
    expect(decideRemoteSave(savedExternalA, draft('https://A.EXAMPLE:443/v1/'))).toEqual({ action: 'save' });
    expect(decideRemoteSave(savedExternalA, draft('https://a.example/v1/?x=1'))).toEqual({ action: 'save' });
  });

  it('伪装本机的外部端点仍需确认', () => {
    for (const raw of [
      'https://localhost.evil.example/v1',
      'https://evil.example/?localhost',
      'https://localhost@evil.example/v1',
    ]) {
      expect(decideRemoteSave(savedLocal, draft(raw)), raw).toEqual({ action: 'confirm' });
    }
  });
});
