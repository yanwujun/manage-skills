import { parseSkillFile } from './frontmatter.js';
import { sha256Hex } from '../utils/sha256.js';
import { utf8Decode, isValidUtf8 } from '../utils/encoding.js';
import { baseName, dirName, joinPath, normalizePath, relativeTo } from '../utils/path.js';
import type { FileSystemReader } from '../utils/fs.js';
import type { AgentInstance, SkillRecord } from '../types/index.js';

export interface ScanOptions {
  /** 技能目录最大递归深度，默认 4（覆盖 <category>/<name>/SKILL.md） */
  maxDepth?: number;
  /** 真实路径去重时是否忽略大小写（Windows 文件系统语义） */
  caseInsensitive?: boolean;
}

const SKILL_FILE = 'SKILL.md';
const GENERATED_DIR = '.skills';
const ROUTER_SKILL = 'magpie-skills';
const ROUTER_BODY = /^SKILL\.md:\s/m;

interface ScanContext {
  visitedDirs: Set<string>;
  seenFiles: Set<string>;
  caseInsensitive: boolean;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function pathKey(path: string, caseInsensitive: boolean): string {
  const normalized = normalizePath(path);
  return caseInsensitive ? normalized.toLowerCase() : normalized;
}

async function realPathOf(fs: FileSystemReader, path: string): Promise<string> {
  try {
    return (await fs.realpath?.(path)) ?? normalizePath(path);
  } catch {
    // 失效链接或越界链接无法解析真实路径时退回规范化路径，避免中断整次扫描
    return normalizePath(path);
  }
}

function isMagpieRouter(path: string, parsed: { frontmatter: { name?: string }; body: string }): boolean {
  return (
    baseName(dirName(path)) === ROUTER_SKILL &&
    parsed.frontmatter.name === ROUTER_SKILL &&
    ROUTER_BODY.test(parsed.body)
  );
}

async function collectSkillFiles(
  fs: FileSystemReader,
  dir: string,
  depth: number,
  maxDepth: number,
  out: Array<{ path: string; viaLink: boolean }>,
  context: ScanContext,
  viaLink: boolean,
): Promise<void> {
  let entries;
  try {
    entries = await fs.readDir(dir);
  } catch {
    return;
  }
  for (const entry of entries) {
    const child = joinPath(dir, entry.name);
    const childViaLink = viaLink || Boolean(entry.isSymbolicLink);
    let isDirectory = entry.isDirectory;
    if (!isDirectory && entry.isSymbolicLink) {
      const followed = await fs.stat(child).catch(() => null);
      isDirectory = Boolean(followed?.isDirectory);
    }
    if (isDirectory) {
      if (entry.name === GENERATED_DIR || depth >= maxDepth) continue;
      const key = pathKey(await realPathOf(fs, child), context.caseInsensitive);
      if (context.visitedDirs.has(key)) continue;
      context.visitedDirs.add(key);
      await collectSkillFiles(fs, child, depth + 1, maxDepth, out, context, childViaLink);
    } else if (entry.name === SKILL_FILE && (entry.isFile || entry.isSymbolicLink)) {
      const key = pathKey(await realPathOf(fs, child), context.caseInsensitive);
      if (context.seenFiles.has(key)) continue;
      context.seenFiles.add(key);
      out.push({ path: child, viaLink: childViaLink });
    }
  }
}

async function readSkill(
  fs: FileSystemReader,
  instance: AgentInstance,
  path: string,
  viaLink: boolean,
): Promise<SkillRecord> {
  const relativePath = relativeTo(path, instance.root);
  const base = {
    id: `${instance.id}:${relativePath}`,
    instanceId: instance.id,
    agent: instance.agent,
    root: instance.root,
    path,
    relativePath,
  };

  try {
    const linkStat = await fs.lstat?.(path);
    const isSymlink = Boolean(linkStat?.isSymbolicLink);
    const linked = isSymlink || viaLink;
    const real = linked ? await fs.realpath?.(path) : undefined;
    const linkFields = linked
      ? { link: 'symlink' as const, ...(real ? { linkTarget: real } : {}) }
      : {};
    if (isSymlink) {
      const followed = await fs.stat(path).catch(() => null);
      if (!followed || (fs.realpath && real === null)) {
        return {
          ...base,
          hash: '',
          size: 0,
          mtimeMs: 0,
          frontmatter: {},
          status: 'invalid',
          errorKind: 'symlink-broken',
          ...linkFields,
          linkBroken: true,
          error: '符号链接失效',
        };
      }
    }

    const bytes = await fs.readFile(path);
    const stat = await fs.stat(path);
    if (!isValidUtf8(bytes)) {
      return {
        ...base,
        hash: sha256Hex(bytes),
        size: stat?.size ?? bytes.length,
        mtimeMs: stat?.mtimeMs ?? 0,
        frontmatter: {},
        status: 'invalid',
        errorKind: 'encoding',
        error: '文件不是有效 UTF-8 编码',
        ...linkFields,
      };
    }
    const parsed = parseSkillFile(utf8Decode(bytes));
    return {
      ...base,
      hash: sha256Hex(bytes),
      size: stat?.size ?? bytes.length,
      mtimeMs: stat?.mtimeMs ?? 0,
      frontmatter: {
        ...parsed.frontmatter,
        name: parsed.frontmatter.name ?? baseName(dirName(path)),
      },
      status: parsed.status,
      ...linkFields,
      ...(parsed.status === 'ok' && isMagpieRouter(path, parsed)
        ? { generated: 'magpie-router' as const }
        : {}),
      ...(parsed.errorKind ? { errorKind: parsed.errorKind } : {}),
      ...(parsed.error ? { error: parsed.error } : {}),
    };
  } catch (error) {
    return {
      ...base,
      hash: '',
      size: 0,
      mtimeMs: 0,
      frontmatter: {},
      status: 'invalid',
      errorKind: 'read-failed',
      error: `读取失败：${errorMessage(error)}`,
    };
  }
}

/** 扫描单个实例，返回其下全部技能记录。 */
export async function scanInstance(
  fs: FileSystemReader,
  instance: AgentInstance,
  options: ScanOptions = {},
): Promise<SkillRecord[]> {
  const maxDepth = options.maxDepth ?? 4;
  const context: ScanContext = {
    visitedDirs: new Set([pathKey(await realPathOf(fs, instance.root), options.caseInsensitive ?? false)]),
    seenFiles: new Set(),
    caseInsensitive: options.caseInsensitive ?? false,
  };
  const files: Array<{ path: string; viaLink: boolean }> = [];
  await collectSkillFiles(fs, instance.root, 0, maxDepth, files, context, false);
  const records: SkillRecord[] = [];
  for (const file of files) {
    records.push(await readSkill(fs, instance, file.path, file.viaLink));
  }
  return records;
}

/** 扫描全部实例，返回按路径排序的记录集合。 */
export async function scanInstances(
  fs: FileSystemReader,
  instances: AgentInstance[],
  options: ScanOptions = {},
): Promise<SkillRecord[]> {
  const records: SkillRecord[] = [];
  for (const instance of instances) {
    records.push(...(await scanInstance(fs, instance, options)));
  }
  return records.sort((a, b) => a.path.localeCompare(b.path));
}