import { sha256Hex } from '../utils/sha256.js';
import { isValidUtf8, utf8Decode, utf8Encode } from '../utils/encoding.js';
import { baseName, joinPath } from '../utils/path.js';
import type { FileSystemReader } from '../utils/fs.js';
import type { SkillFrontmatter, SkillRecord, SourceConfig, SkillStatus } from '../types/index.js';
import { parseSkillFile } from './frontmatter.js';
import type { SourceGitRunner } from './hub.js';

/** 源仓库扫描时忽略的目录名。 */
export const SOURCE_IGNORED_DIRS = new Set(['.git', 'node_modules', 'dist', 'vendor']);

/** 单源默认最多索引的技能数。 */
export const DEFAULT_SOURCE_MAX_SKILLS = 1000;

/** 单文件超过该大小跳过，避免恶意仓库或误入的大文件拖垮扫描。 */
export const SOURCE_MAX_FILE_BYTES = 2 * 1024 * 1024;

/** 归一化远程地址：小写、去尾部斜杠与 `.git` 后缀。 */
export function normalizeSourceUrl(url: string): string {
  return url.trim().toLowerCase().replace(/\/+$/, '').replace(/\.git$/, '');
}

function slugOf(url: string): string {
  const normalized = normalizeSourceUrl(url)
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .replace(/^git@/, '');
  const segments = normalized.split(/[/:]/).filter(Boolean);
  const last = segments[segments.length - 1] ?? 'source';
  const slug = last.replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  return slug || 'source';
}

/**
 * 生成稳定的 source-id：`<仓库名 slug>-<归一化 URL 的 sha256 前 8 位>`。
 * 显式 id 会被规整为可安全用作目录名的字符集。
 */
export function sourceIdFor(url: string, explicitId?: string): string {
  const explicit = explicitId?.trim();
  if (explicit) {
    const safe = explicit.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
    // 拒绝 `.`、`..` 与仅由点号组成的目录名，避免显式 id 变成路径穿越段。
    if (safe && !/^\.+$/.test(safe)) return safe;
  }
  const hash = sha256Hex(utf8Encode(normalizeSourceUrl(url))).slice(0, 8);
  return `${slugOf(url)}-${hash}`;
}

/** 一个源仓库中发现的技能。 */
export interface SourceSkillEntry {
  /** 技能目录相对仓库根的路径（始终使用 `/`） */
  relativeDir: string;
  /** SKILL.md 绝对路径 */
  skillPath: string;
  /** SKILL.md 相对仓库根的路径 */
  relativePath: string;
  name: string;
  frontmatter: SkillFrontmatter;
  status: SkillStatus;
  error?: string;
  hash: string;
  size: number;
  mtimeMs: number;
}

export interface SourceScanOptions {
  maxSkills?: number;
  maxFileBytes?: number;
  /** 递归深度上限，防止异常嵌套 */
  maxDepth?: number;
}

export interface SourceScanResult {
  skills: SourceSkillEntry[];
  /** 扫描到的技能目录总数（含被上限截断的） */
  totalFound: number;
  /** 因上限未索引的数量 */
  truncated: number;
  warnings: string[];
  /** 仓库根目录检测到的许可证文本（首行），未声明为 null */
  license: string | null;
}

function lstatOf(fs: FileSystemReader, path: string) {
  return fs.lstat ? fs.lstat(path) : fs.stat(path);
}

function posixRel(parts: string[]): string {
  return parts.filter(Boolean).join('/');
}

export interface ReadSourceLicenseOptions {
  /** 单文件大小上限；超过时跳过读取并记录告警。 */
  maxFileBytes?: number;
  /** 可选的告警收集数组。 */
  warnings?: string[];
}

/** 在仓库根目录查找许可证文件，返回首行文本。 */
export async function readSourceLicense(
  fs: FileSystemReader,
  root: string,
  options: ReadSourceLicenseOptions = {},
): Promise<string | null> {
  const maxFileBytes = options.maxFileBytes ?? SOURCE_MAX_FILE_BYTES;
  const candidates = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'COPYING', 'COPYING.md'];
  for (const name of candidates) {
    const path = joinPath(root, name);
    const stat = await lstatOf(fs, path);
    if (!stat?.isFile || stat.isSymbolicLink) continue;
    if (stat.size > maxFileBytes) {
      options.warnings?.push(`跳过超大 LICENSE：${name}`);
      continue;
    }
    const bytes = await fs.readFile(path);
    if (!isValidUtf8(bytes)) continue;
    const text = utf8Decode(bytes);
    const firstLine = text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean);
    return firstLine ? firstLine.slice(0, 120) : name;
  }
  return null;
}

interface CollectedFile {
  rel: string;
  abs: string;
  size: number;
}

async function collectFiles(
  fs: FileSystemReader,
  dir: string,
  options: { maxFileBytes: number; maxDepth: number; warnings: string[] },
): Promise<CollectedFile[]> {
  const files: CollectedFile[] = [];

  const walk = async (current: string, relParts: string[], depth: number): Promise<void> => {
    if (depth > options.maxDepth) return;
    const entries = await fs.readDir(current);
    for (const entry of entries) {
      if (SOURCE_IGNORED_DIRS.has(entry.name.toLowerCase())) continue;
      const abs = joinPath(current, entry.name);
      const stat = await lstatOf(fs, abs);
      if (!stat || stat.isSymbolicLink) continue;
      const rel = [...relParts, entry.name];
      if (stat.isDirectory) {
        await walk(abs, rel, depth + 1);
        continue;
      }
      if (!stat.isFile) continue;
      if (stat.size > options.maxFileBytes) {
        options.warnings.push(`跳过超大文件：${posixRel(rel)}`);
        continue;
      }
      files.push({ rel: posixRel(rel), abs, size: stat.size });
    }
  };

  await walk(dir, [], 0);
  files.sort((a, b) => a.rel.localeCompare(b.rel));
  return files;
}

async function hashSkillDirectory(
  fs: FileSystemReader,
  skillDir: string,
  options: { maxFileBytes: number; maxDepth: number; warnings: string[] },
): Promise<string> {
  const files = await collectFiles(fs, skillDir, options);
  const manifest: string[] = [];
  for (const file of files) {
    const bytes = await fs.readFile(file.abs);
    manifest.push(`${file.rel}\t${sha256Hex(bytes)}`);
  }
  return sha256Hex(utf8Encode(manifest.join('\n')));
}

/** 列出技能目录下全部文件（相对技能目录，`/` 分隔）。 */
export async function listSkillFiles(
  fs: FileSystemReader,
  skillDir: string,
  options: { maxDepth?: number; warnings?: string[] } = {},
): Promise<string[]> {
  const files = await collectFiles(fs, skillDir, {
    maxFileBytes: Number.MAX_SAFE_INTEGER,
    maxDepth: options.maxDepth ?? 12,
    warnings: options.warnings ?? [],
  });
  return files.map((file) => file.rel);
}

/**
 * 递归扫描源仓库中的全部 `SKILL.md`：
 * 忽略构建目录与符号链接，按路径排序取前 `maxSkills` 个。
 */
export async function scanSourceRepo(
  fs: FileSystemReader,
  root: string,
  options: SourceScanOptions = {},
): Promise<SourceScanResult> {
  const maxSkills = options.maxSkills ?? DEFAULT_SOURCE_MAX_SKILLS;
  const maxFileBytes = options.maxFileBytes ?? SOURCE_MAX_FILE_BYTES;
  const maxDepth = options.maxDepth ?? 12;
  const warnings: string[] = [];
  const found: Array<{ abs: string; relParts: string[] }> = [];

  const walk = async (dir: string, relParts: string[], depth: number): Promise<void> => {
    if (depth > maxDepth) return;
    const entries = await fs.readDir(dir);
    for (const entry of entries) {
      if (SOURCE_IGNORED_DIRS.has(entry.name.toLowerCase())) continue;
      const abs = joinPath(dir, entry.name);
      const stat = await lstatOf(fs, abs);
      if (!stat || stat.isSymbolicLink) {
        if (stat?.isSymbolicLink) warnings.push(`跳过符号链接：${posixRel([...relParts, entry.name])}`);
        continue;
      }
      if (!stat.isDirectory) continue;
      const rel = [...relParts, entry.name];
      const skillPath = joinPath(abs, 'SKILL.md');
      const skillStat = await lstatOf(fs, skillPath);
      if (skillStat?.isFile && !skillStat.isSymbolicLink) {
        found.push({ abs, relParts: rel });
      }
      await walk(abs, rel, depth + 1);
    }
  };

  await walk(root, [], 0);
  found.sort((a, b) => posixRel(a.relParts).localeCompare(posixRel(b.relParts)));

  const selected = found.slice(0, maxSkills);
  const skills: SourceSkillEntry[] = [];
  for (const item of selected) {
    const relativeDir = posixRel(item.relParts);
    const skillPath = joinPath(item.abs, 'SKILL.md');
    const stat = await lstatOf(fs, skillPath);
    if (!stat) continue;
    if (stat.size > maxFileBytes) {
      warnings.push(`跳过超大 SKILL.md：${relativeDir}/SKILL.md`);
      const hash = await hashSkillDirectory(fs, item.abs, { maxFileBytes, maxDepth, warnings });
      skills.push({
        relativeDir,
        skillPath,
        relativePath: posixRel([...item.relParts, 'SKILL.md']),
        name: baseName(item.abs),
        frontmatter: {},
        status: 'invalid',
        error: `SKILL.md 超过大小上限（${maxFileBytes} 字节），未读取`,
        hash,
        size: stat.size,
        mtimeMs: stat.mtimeMs,
      });
      continue;
    }
    const bytes = await fs.readFile(skillPath);
    const parsed: { frontmatter: SkillFrontmatter; status: SkillStatus; error?: string } =
      isValidUtf8(bytes)
        ? parseSkillFile(utf8Decode(bytes))
        : {
            frontmatter: {},
            status: 'invalid',
            error: '文件不是有效 UTF-8 编码',
          };
    const hash = await hashSkillDirectory(fs, item.abs, { maxFileBytes, maxDepth, warnings });
    skills.push({
      relativeDir,
      skillPath,
      relativePath: posixRel([...item.relParts, 'SKILL.md']),
      name: parsed.frontmatter.name ?? baseName(item.abs),
      frontmatter: parsed.frontmatter,
      status: parsed.status,
      ...(parsed.error ? { error: parsed.error } : {}),
      hash,
      size: stat.size,
      mtimeMs: stat.mtimeMs,
    });
  }

  return {
    skills,
    totalFound: found.length,
    truncated: Math.max(0, found.length - selected.length),
    warnings,
    license: await readSourceLicense(fs, root, { maxFileBytes, warnings }),
  };
}

/** 审阅基准的最小结构，与 `sources-state.json` 的技能条目兼容。 */
export interface SourceReviewSnapshot {
  skills: Record<string, { hash: string; reviewedCommit: string }>;
}

/** 把扫描结果转成索引条目；按审阅基准计算 `unreviewed`。 */
export function buildSourceRecords(
  source: SourceConfig & { id: string },
  root: string,
  entries: SourceSkillEntry[],
  license: string | null,
  state?: SourceReviewSnapshot | null,
): SkillRecord[] {
  return entries.map((entry) => {
    const reviewed = state?.skills[entry.relativeDir];
    const record: SkillRecord = {
      id: `source:${source.id}:${entry.relativeDir}`,
      instanceId: `source:${source.id}`,
      agent: 'custom',
      root,
      path: entry.skillPath,
      relativePath: entry.relativePath,
      hash: entry.hash,
      size: entry.size,
      mtimeMs: entry.mtimeMs,
      frontmatter: entry.frontmatter,
      status: entry.status,
      ...(entry.error ? { error: entry.error } : {}),
      origin: 'source',
      sourceId: source.id,
      sourceUrl: source.url,
      ...(source.label ? { sourceLabel: source.label } : {}),
      ...(license ? { license } : {}),
      unreviewed: !reviewed || reviewed.hash !== entry.hash,
      ...(reviewed ? { reviewedHash: reviewed.hash } : {}),
    };
    return record;
  });
}

export interface SourceReviewChange {
  relativeDir: string;
  name: string;
  change: 'added' | 'modified' | 'deleted';
  /** 仓库内相对路径的文件列表 */
  files: string[];
  reviewedCommit: string | null;
  reviewedHash: string | null;
  currentHash: string | null;
}

/**
 * 生成按源审阅数据：
 * - 无审阅基准 → added；
 * - 有基准且 hash 不同 → modified；
 * - 基准中已不存在 → deleted。
 * 文件列表使用每个技能自己的 `reviewedCommit`，因此跳过不会丢上下文。
 */
export async function buildSourceReview(
  fs: FileSystemReader,
  git: SourceGitRunner,
  root: string,
  entries: SourceSkillEntry[],
  state: SourceReviewSnapshot | null | undefined,
  head: string,
): Promise<SourceReviewChange[]> {
  const snapshots = state?.skills ?? {};
  const currentByDir = new Map(entries.map((entry) => [entry.relativeDir, entry]));
  const changes: SourceReviewChange[] = [];

  for (const entry of entries) {
    const reviewed = snapshots[entry.relativeDir];
    if (reviewed && reviewed.hash === entry.hash) continue;
    let files: string[] = [];
    if (!reviewed) {
      const relativeToSkill = await listSkillFiles(fs, joinPath(root, entry.relativeDir));
      files = relativeToSkill.map((file) => posixRel([entry.relativeDir, file]));
    } else {
      try {
        const changed = await git.diffNames(root, reviewed.reviewedCommit, head);
        files = changed.filter(
          (path) => path === entry.relativeDir || path.startsWith(`${entry.relativeDir}/`),
        );
      } catch {
        files = [];
      }
    }
    changes.push({
      relativeDir: entry.relativeDir,
      name: entry.name,
      change: reviewed ? 'modified' : 'added',
      files,
      reviewedCommit: reviewed?.reviewedCommit ?? null,
      reviewedHash: reviewed?.hash ?? null,
      currentHash: entry.hash,
    });
  }

  for (const [relativeDir, reviewed] of Object.entries(snapshots)) {
    if (currentByDir.has(relativeDir)) continue;
    let files: string[] = [];
    try {
      const changed = await git.diffNames(root, reviewed.reviewedCommit, head);
      files = changed.filter(
        (path) => path === relativeDir || path.startsWith(`${relativeDir}/`),
      );
    } catch {
      files = [];
    }
    changes.push({
      relativeDir,
      name: baseName(relativeDir),
      change: 'deleted',
      files,
      reviewedCommit: reviewed.reviewedCommit,
      reviewedHash: reviewed.hash,
      currentHash: null,
    });
  }

  changes.sort((a, b) => a.relativeDir.localeCompare(b.relativeDir));
  return changes;
}