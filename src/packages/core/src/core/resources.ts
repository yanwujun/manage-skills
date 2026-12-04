import { baseName, joinPath } from '../utils/path.js';
import type { FileSystemReader } from '../utils/fs.js';
import type { AgentId } from '../types/index.js';

/** 非技能的只读资源类别（不参与同步与编辑）。 */
export type ReadOnlyResourceKind = 'commands' | 'memory' | 'mcp' | 'hooks' | 'subagents';

export const READ_ONLY_RESOURCE_KINDS: ReadOnlyResourceKind[] = [
  'commands',
  'memory',
  'mcp',
  'hooks',
  'subagents',
];

export interface ReadOnlyResource {
  kind: ReadOnlyResourceKind;
  agent: AgentId;
  name: string;
  path: string;
  size: number;
  mtimeMs: number;
}

interface ResourceLocation {
  kind: ReadOnlyResourceKind;
  agent: AgentId;
  /** 相对用户主目录的路径 */
  relativePath: string;
  /** file：单文件（存在即一条）；dir：目录内匹配扩展名的文件（一层） */
  mode: 'file' | 'dir';
  extensions?: string[];
}

/**
 * 各 Agent 非技能资源的约定位置（相对用户主目录）。
 * 路径为常见约定，集中在此表维护，新增 Agent 或路径变化时只改这里。
 */
export const RESOURCE_LOCATIONS: ResourceLocation[] = [
  { kind: 'commands', agent: 'claude-code', relativePath: '.claude/commands', mode: 'dir', extensions: ['.md'] },
  { kind: 'memory', agent: 'claude-code', relativePath: '.claude/CLAUDE.md', mode: 'file' },
  { kind: 'mcp', agent: 'claude-code', relativePath: '.claude.json', mode: 'file' },
  { kind: 'hooks', agent: 'claude-code', relativePath: '.claude/settings.json', mode: 'file' },
  { kind: 'subagents', agent: 'claude-code', relativePath: '.claude/agents', mode: 'dir', extensions: ['.md'] },

  { kind: 'commands', agent: 'cursor', relativePath: '.cursor/commands', mode: 'dir', extensions: ['.md'] },
  { kind: 'memory', agent: 'cursor', relativePath: '.cursor/rules', mode: 'dir', extensions: ['.mdc', '.md'] },
  { kind: 'mcp', agent: 'cursor', relativePath: '.cursor/mcp.json', mode: 'file' },
  { kind: 'hooks', agent: 'cursor', relativePath: '.cursor/hooks.json', mode: 'file' },
  { kind: 'subagents', agent: 'cursor', relativePath: '.cursor/agents', mode: 'dir', extensions: ['.md'] },

  { kind: 'commands', agent: 'codex', relativePath: '.codex/prompts', mode: 'dir', extensions: ['.md'] },
  { kind: 'memory', agent: 'codex', relativePath: '.codex/AGENTS.md', mode: 'file' },
  { kind: 'mcp', agent: 'codex', relativePath: '.codex/config.toml', mode: 'file' },
  { kind: 'hooks', agent: 'codex', relativePath: '.codex/hooks.json', mode: 'file' },

  { kind: 'memory', agent: 'hermes', relativePath: '.hermes/memories', mode: 'dir', extensions: ['.md'] },
  { kind: 'mcp', agent: 'hermes', relativePath: '.hermes/config.yaml', mode: 'file' },
];

function matchesExtension(name: string, extensions?: string[]): boolean {
  if (!extensions || extensions.length === 0) return true;
  const lower = name.toLowerCase();
  return extensions.some((ext) => lower.endsWith(ext));
}

/** 资源目录最多向下扫描的层数，避免异常深的目录拖慢启动。 */
const RESOURCE_MAX_DEPTH = 5;

async function collectResourceFiles(
  fs: FileSystemReader,
  location: ResourceLocation,
  directory: string,
  depth: number,
  result: ReadOnlyResource[],
): Promise<void> {
  if (depth > RESOURCE_MAX_DEPTH) return;
  const entries = await fs.readDir(directory);
  for (const entry of entries) {
    const filePath = joinPath(directory, entry.name);
    if (entry.isDirectory) {
      await collectResourceFiles(fs, location, filePath, depth + 1, result);
      continue;
    }
    if (!entry.isFile || !matchesExtension(entry.name, location.extensions)) continue;
    const fileStat = await fs.stat(filePath);
    if (!fileStat?.isFile) continue;
    result.push({
      kind: location.kind,
      agent: location.agent,
      name: entry.name,
      path: filePath,
      size: fileStat.size,
      mtimeMs: fileStat.mtimeMs,
    });
  }
}

/**
 * 扫描 4 个 Agent 的非技能只读资源。
 * 缺失的路径直接跳过，不报错；只读，不写入任何文件。
 */
export async function scanReadOnlyResources(
  fs: FileSystemReader,
  env: { homedir: string },
): Promise<ReadOnlyResource[]> {
  const result: ReadOnlyResource[] = [];

  for (const location of RESOURCE_LOCATIONS) {
    const target = joinPath(env.homedir, ...location.relativePath.split('/'));
    const stat = await fs.stat(target);
    if (!stat) continue;

    if (location.mode === 'file') {
      if (!stat.isFile) continue;
      result.push({
        kind: location.kind,
        agent: location.agent,
        name: baseName(target),
        path: target,
        size: stat.size,
        mtimeMs: stat.mtimeMs,
      });
      continue;
    }

    if (!stat.isDirectory) continue;
    await collectResourceFiles(fs, location, target, 0, result);
  }

  return result.sort((a, b) => a.kind.localeCompare(b.kind) || a.agent.localeCompare(b.agent) || a.name.localeCompare(b.name));
}

/** 按类别统计数量，用于侧边栏计数。 */
export function countReadOnlyResources(resources: ReadOnlyResource[]): Record<ReadOnlyResourceKind, number> {
  const counts: Record<ReadOnlyResourceKind, number> = {
    commands: 0,
    memory: 0,
    mcp: 0,
    hooks: 0,
    subagents: 0,
  };
  for (const item of resources) counts[item.kind] += 1;
  return counts;
}
