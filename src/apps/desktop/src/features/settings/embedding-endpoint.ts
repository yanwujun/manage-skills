/**
 * 远程嵌入端点判定与保存决策（纯函数）。
 *
 * 规则：
 * - 仅接受 http:/https:；本机例外严格为 http: 且 hostname 精确等于
 *   localhost / 127.0.0.1 / ::1；非本机端点必须使用 https:。
 * - 规范化 endpointKey = scheme + host（小写、IPv6 去括号）+ 非默认端口 + pathname（去尾斜杠），
 *   忽略 query/hash；规范化后相同不重复确认。
 */

export interface EmbeddingEndpoint {
  raw: string;
  url: string;
  protocol: 'http:' | 'https:';
  hostname: string;
  isLocal: boolean;
  endpointKey: string;
}

export type ParseEmbeddingEndpointResult =
  | { ok: true; endpoint: EmbeddingEndpoint }
  | { ok: false; error: string };

export interface SavedEmbeddingState {
  provider: 'local' | 'remote';
  remoteEnabled: boolean;
  endpointKey: string | null;
}

export interface DraftEmbeddingState {
  provider: 'local' | 'remote';
  baseUrl: string;
  remoteEnabled: boolean;
}

export type RemoteSaveDecision =
  | { action: 'save' }
  | { action: 'confirm' }
  | { action: 'error'; error: string };

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

function normalizeHost(hostname: string): string {
  return hostname.toLowerCase().replace(/^\[|\]$/g, '');
}

function buildEndpointKey(url: URL): string {
  const host = normalizeHost(url.hostname);
  const port = url.port ? `:${url.port}` : '';
  const path = url.pathname.replace(/\/+$/, '');
  return `${url.protocol}//${host}${port}${path}`;
}

export function parseEmbeddingEndpoint(raw: string): ParseEmbeddingEndpointResult {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: 'baseUrl 不能为空' };

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return { ok: false, error: '端点不是合法的 URL' };
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, error: '端点仅支持 http/https 协议' };
  }
  if (!url.hostname) {
    return { ok: false, error: '端点缺少主机名' };
  }

  const hostname = url.hostname;
  const isLocal =
    url.protocol === 'http:' && LOCAL_HOSTNAMES.has(hostname.toLowerCase());

  if (!isLocal && url.protocol !== 'https:') {
    return { ok: false, error: '非本机端点必须使用 HTTPS（http 仅允许 localhost/127.0.0.1/::1）' };
  }

  return {
    ok: true,
    endpoint: {
      raw: trimmed,
      url: url.toString(),
      protocol: url.protocol,
      hostname,
      isLocal,
      endpointKey: buildEndpointKey(url),
    },
  };
}

export function getPlaintextApiKeyWarning(ignored: boolean): string | null {
  return ignored
    ? '检测到 config.json 中存在明文 apiKey 字段，已忽略该字段。请通过 Windows 凭据管理器保存 API Key，并从 config.json 中删除 apiKey 字段。'
    : null;
}

export function decideRemoteSave(
  saved: SavedEmbeddingState,
  draft: DraftEmbeddingState,
): RemoteSaveDecision {
  if (draft.provider === 'local' || draft.remoteEnabled === false) {
    return { action: 'save' };
  }

  const parsed = parseEmbeddingEndpoint(draft.baseUrl);
  if (!parsed.ok) {
    return { action: 'error', error: parsed.error };
  }

  if (parsed.endpoint.isLocal) {
    return { action: 'save' };
  }

  const alreadyEnabledExternal =
    saved.provider === 'remote' && saved.remoteEnabled && saved.endpointKey !== null;
  if (
    alreadyEnabledExternal &&
    saved.endpointKey === parsed.endpoint.endpointKey
  ) {
    return { action: 'save' };
  }

  return { action: 'confirm' };
}
