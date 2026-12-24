const WINDOWS_PATH = /^([A-Za-z]:[\\/]|\\\\)/;

export function isWindowsPath(path: string): boolean {
  return WINDOWS_PATH.test(path);
}

function separatorOf(path: string): string {
  return isWindowsPath(path) ? '\\' : '/';
}

function stripTrailing(path: string): string {
  let result = path;
  while (result.length > 1 && (result.endsWith('/') || result.endsWith('\\'))) {
    result = result.slice(0, -1);
  }
  return result;
}

/** 拼接路径片段，分隔符由基准路径决定；不解析 `.` 与 `..`。 */
export function joinPath(base: string, ...segments: string[]): string {
  const sep = separatorOf(base);
  let result = stripTrailing(base);
  for (const segment of segments) {
    const clean = segment
      .replace(/^[\\/]+/, '')
      .replace(/[\\/]+$/, '')
      .replace(/[\\/]+/g, sep);
    if (!clean) continue;
    result = result.endsWith(sep) ? `${result}${clean}` : `${result}${sep}${clean}`;
  }
  return result;
}

function splitRoot(path: string, sep: string): { root: string; rest: string } {
  if (/^[A-Za-z]:[\\/]/.test(path)) {
    return { root: `${path.slice(0, 2)}${sep}`, rest: path.slice(3) };
  }
  if (path.startsWith('\\\\')) {
    const parts = path.slice(2).split(/[\\/]+/).filter(Boolean);
    if (parts.length >= 2) {
      return {
        root: `\\\\${parts[0]}\\${parts[1]}`,
        rest: parts.slice(2).join(sep),
      };
    }
    return { root: '\\\\', rest: path.slice(2) };
  }
  if (path.startsWith('/') || path.startsWith('\\')) {
    return { root: sep, rest: path.slice(1) };
  }
  return { root: '', rest: path };
}

/**
 * 词法解析路径：统一分隔符、去掉 `.` 并折叠 `..`，不访问磁盘。
 * 绝对路径不会越过根；相对路径保留无法消去的开头 `..`。
 */
export function resolvePath(path: string): string {
  if (!path) return '';
  const sep = separatorOf(path);
  const isUnc = sep === '\\' && path.startsWith('\\\\');
  const unified = isUnc
    ? `\\\\${path.slice(2).replace(/[\\/]+/g, sep)}`
    : path.replace(/[\\/]+/g, sep);
  const { root, rest } = splitRoot(unified, sep);
  const segments: string[] = [];
  for (const part of rest.split(sep)) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (segments.length > 0 && segments[segments.length - 1] !== '..') {
        segments.pop();
      } else if (!root) {
        segments.push('..');
      }
      continue;
    }
    segments.push(part);
  }
  if (root) {
    if (root.endsWith(sep)) return segments.length > 0 ? `${root}${segments.join(sep)}` : root;
    return segments.length > 0 ? `${root}${sep}${segments.join(sep)}` : root;
  }
  return segments.join(sep);
}

/** 统一分隔符、解析 `.`/`..` 并去掉末尾分隔符。 */
export function normalizePath(path: string): string {
  const resolved = resolvePath(path);
  if (!resolved) return resolved;
  const sep = separatorOf(resolved);
  const { root } = splitRoot(resolved, sep);
  if (root && resolved === root) return resolved;
  return stripTrailing(resolved);
}

/** 判断 child 是否位于 parent 之下（含相等）。Windows 路径忽略大小写。 */
export function isUnderPath(child: string, parent: string, caseInsensitive = false): boolean {
  const nc = normalizePath(child);
  const np = normalizePath(parent);
  if (!nc || !np) return false;
  const ignoreCase = caseInsensitive || isWindowsPath(nc) || isWindowsPath(np);
  const c = ignoreCase ? nc.toLowerCase() : nc;
  const p = ignoreCase ? np.toLowerCase() : np;
  if (c === p) return true;
  const sep = separatorOf(p);
  const prefix = p.endsWith(sep) ? p : `${p}${sep}`;
  return c.startsWith(prefix);
}

/** 比较两个路径是否指向同一位置。 */
export function isSamePath(a: string, b: string, caseInsensitive = false): boolean {
  const na = normalizePath(a);
  const nb = normalizePath(b);
  const ignoreCase = caseInsensitive || isWindowsPath(na) || isWindowsPath(nb);
  return ignoreCase ? na.toLowerCase() === nb.toLowerCase() : na === nb;
}

/** 校验技能名是否为安全单段名称：拒绝空、首尾空白、`.`/`..`、路径分隔符、盘符冒号与控制字符。 */
export function isSafeSkillName(name: string): boolean {
  if (name.length === 0 || name.trim() !== name) return false;
  if (name === '.' || name === '..') return false;
  if (/[\\/:]/.test(name)) return false;
  for (let index = 0; index < name.length; index += 1) {
    const code = name.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) return false;
  }
  return true;
}

export function assertSafeSkillName(name: string): void {
  if (!isSafeSkillName(name)) {
    throw new Error(`非法技能名：${JSON.stringify(name)}（仅允许不含路径分隔符与控制字符的单段名称）`);
  }
}

/** 取路径最后一段。 */
export function baseName(path: string): string {
  const normalized = normalizePath(path);
  const sep = separatorOf(normalized);
  const index = normalized.lastIndexOf(sep);
  return index >= 0 ? normalized.slice(index + 1) : normalized;
}

/** 取父目录；盘符根（C:\）单独处理。 */
export function dirName(path: string): string {
  const normalized = normalizePath(path);
  const sep = separatorOf(normalized);
  const index = normalized.lastIndexOf(sep);
  if (index < 0) return normalized;
  if (index === 2 && /^[A-Za-z]:[\\/]/.test(normalized)) return normalized.slice(0, 3);
  if (index === 0) return sep;
  return normalized.slice(0, index);
}

/** 计算 path 相对 base 的路径；不在 base 之下时原样返回。 */
export function relativeTo(path: string, base: string, caseInsensitive = false): string {
  const normalizedPath = normalizePath(path);
  const normalizedBase = normalizePath(base);
  const sep = separatorOf(normalizedBase);
  const ignoreCase = caseInsensitive || isWindowsPath(normalizedPath) || isWindowsPath(normalizedBase);
  const cmpPath = ignoreCase ? normalizedPath.toLowerCase() : normalizedPath;
  const cmpBase = ignoreCase ? normalizedBase.toLowerCase() : normalizedBase;
  if (cmpPath === cmpBase) return '';
  const prefix = cmpBase.endsWith(sep) ? cmpBase : `${cmpBase}${sep}`;
  if (!cmpPath.startsWith(prefix)) return normalizedPath;
  return normalizedPath.slice(prefix.length);
}
