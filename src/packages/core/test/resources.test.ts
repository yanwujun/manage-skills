import { describe, expect, it } from 'vitest';
import { countReadOnlyResources, scanReadOnlyResources } from '../src/index.js';
import { createMemoryFs } from './helpers/memory-fs.js';

const HOME = '/home/dev';

describe('scanReadOnlyResources', () => {
  it('空主目录返回空列表且不报错', async () => {
    const memory = createMemoryFs();
    const resources = await scanReadOnlyResources(memory.fs, { homedir: HOME });
    expect(resources).toEqual([]);
    expect(countReadOnlyResources(resources)).toEqual({
      commands: 0,
      memory: 0,
      mcp: 0,
      hooks: 0,
      subagents: 0,
    });
  });

  it('按类别与 Agent 发现 commands / memory / mcp / hooks / subagents', async () => {
    const memory = createMemoryFs({
      [`${HOME}/.claude/commands/review.md`]: '# review',
      [`${HOME}/.claude/commands/notes.txt`]: 'ignored: wrong extension',
      [`${HOME}/.claude/CLAUDE.md`]: '# memory',
      [`${HOME}/.claude.json`]: '{"mcpServers":{}}',
      [`${HOME}/.claude/settings.json`]: '{"hooks":{}}',
      [`${HOME}/.claude/agents/planner.md`]: '# agent',
      [`${HOME}/.cursor/rules/style.mdc`]: 'rule',
      [`${HOME}/.cursor/mcp.json`]: '{}',
      [`${HOME}/.codex/prompts/fix.md`]: 'prompt',
    });

    const resources = await scanReadOnlyResources(memory.fs, { homedir: HOME });
    const counts = countReadOnlyResources(resources);

    expect(counts).toEqual({ commands: 2, memory: 2, mcp: 2, hooks: 1, subagents: 1 });
    expect(resources.map((item) => item.name)).not.toContain('notes.txt');
    expect(resources.find((item) => item.name === 'review.md')).toMatchObject({
      kind: 'commands',
      agent: 'claude-code',
      path: `${HOME}/.claude/commands/review.md`,
    });
  });

  it('递归扫描命令与规则子目录，仍按扩展名过滤', async () => {
    const memory = createMemoryFs({
      [`${HOME}/.claude/commands/ops/deploy.md`]: '# deploy',
      [`${HOME}/.claude/commands/ops/notes.txt`]: 'ignored',
      [`${HOME}/.cursor/rules/frontend/react.mdc`]: 'rule',
    });

    const resources = await scanReadOnlyResources(memory.fs, { homedir: HOME });
    const paths = resources.map((item) => item.path);

    expect(paths).toContain(`${HOME}/.claude/commands/ops/deploy.md`);
    expect(paths).toContain(`${HOME}/.cursor/rules/frontend/react.mdc`);
    expect(paths).not.toContain(`${HOME}/.claude/commands/ops/notes.txt`);
  });

  it('目录存在但为文件时忽略，不产生误报', async () => {
    const memory = createMemoryFs({ [`${HOME}/.claude/agents`]: 'not-a-dir' });
    const resources = await scanReadOnlyResources(memory.fs, { homedir: HOME });
    expect(resources.filter((item) => item.kind === 'subagents')).toHaveLength(0);
  });
});
