import { promises as fsp } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

const runnerState = vi.hoisted(() => ({
  executableCalls: 0,
  commandCalls: 0,
}));

vi.mock('../src/io/runner.js', () => ({
  resolveExecutable: async (command: string) => {
    runnerState.executableCalls += 1;
    return command;
  },
  runCommand: async () => {
    runnerState.commandCalls += 1;
    return { text: 'ok', timedOut: false, durationMs: 5 };
  },
}));

const { runEvalCompare } = await import('../src/commands/eval.js');

let workDir = '';
let previousHome = '';
let previousUserProfile = '';

function useHome(home: string): void {
  process.env['HOME'] = home;
  process.env['USERPROFILE'] = home;
}

function captureConsole(): { stdout: string[]; stderr: string[] } {
  const stdout: string[] = [];
  const stderr: string[] = [];
  vi.spyOn(console, 'log').mockImplementation((...args) => {
    stdout.push(args.map(String).join(' '));
  });
  vi.spyOn(console, 'error').mockImplementation((...args) => {
    stderr.push(args.map(String).join(' '));
  });
  return { stdout, stderr };
}

async function createFixture(): Promise<{ home: string; skillPath: string }> {
  const home = join(workDir, 'home-eval');
  useHome(home);
  const skillDir = join(home, '.claude', 'skills', 'foo');
  const skillPath = join(skillDir, 'SKILL.md');
  await fsp.mkdir(join(skillDir, 'evals'), { recursive: true });
  await fsp.mkdir(join(home, '.manage-skills', 'blobs'), { recursive: true });
  await fsp.writeFile(skillPath, '---\nname: foo\n---\n\nok\n', 'utf8');
  await fsp.writeFile(
    join(home, '.manage-skills', 'config.json'),
    JSON.stringify({ evalRunner: { command: 'fake-runner', args: ['-p'], input: 'stdin' } }),
    'utf8',
  );
  await fsp.writeFile(
    join(skillDir, 'evals', 'cases.json'),
    JSON.stringify([
      { id: 'c1', prompt: '执行 foo', expect: { contains: ['ok'] } },
      { id: 'c2', prompt: '执行 bar', expect: { contains: ['ok'] } },
    ]),
    'utf8',
  );
  const entries = [
    {
      path: skillPath,
      agent: 'claude-code',
      name: 'foo',
      hash: 'h1',
      size: 10,
      mtimeMs: 1000,
      version: '1.0.0',
      cause: 'scan',
      recordedAt: '2026-12-23T00:00:00.000Z',
    },
    {
      path: skillPath,
      agent: 'claude-code',
      name: 'foo',
      hash: 'h2',
      size: 10,
      mtimeMs: 2000,
      version: '1.0.1',
      cause: 'scan',
      recordedAt: '2026-12-24T00:00:00.000Z',
    },
  ];
  await fsp.writeFile(
    join(home, '.manage-skills', 'history.jsonl'),
    entries.map((entry) => JSON.stringify(entry)).join('\n') + '\n',
    'utf8',
  );
  await fsp.writeFile(join(home, '.manage-skills', 'blobs', 'h1.md'), 'old skill', 'utf8');
  await fsp.writeFile(join(home, '.manage-skills', 'blobs', 'h2.md'), 'new skill', 'utf8');
  return { home, skillPath };
}

beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), 'manage-skills-cli-eval-'));
  previousHome = process.env['HOME'] ?? '';
  previousUserProfile = process.env['USERPROFILE'] ?? '';
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  if (previousHome) process.env['HOME'] = previousHome;
  else delete process.env['HOME'];
  if (previousUserProfile) process.env['USERPROFILE'] = previousUserProfile;
  else delete process.env['USERPROFILE'];
  await rm(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}, 60_000);

describe('CLI eval --json', () => {
  it('stdout 只输出可解析 JSON，进度与临时目录提示写入 stderr', async () => {
    const { home } = await createFixture();
    const { stdout, stderr } = captureConsole();

    const code = await runEvalCompare({
      action: 'compare',
      skill: 'foo',
      runs: '1',
      yes: true,
      json: true,
      keep: true,
    });

    expect(code).toBe(0);
    expect(stdout).toHaveLength(1);
    const parsed = JSON.parse(stdout[0]!) as { skill: string; results: unknown[] };
    expect(parsed.skill).toBe('foo');
    expect(parsed.results).toHaveLength(4);
    expect(runnerState.commandCalls).toBe(4);

    const errText = stderr.join('\n');
    expect(errText).toContain('预计调用 4 次');
    expect(errText).toContain('临时工作区：');
    expect(stdout[0]).not.toContain('预计调用');
    expect(stdout[0]).not.toContain('临时工作区');

    const match = /临时工作区：(.*)/.exec(errText);
    if (match?.[1]) {
      await rm(match[1].trim(), { recursive: true, force: true });
    }
    await expect(fsp.stat(join(home, '.manage-skills', 'evals', 'results'))).toBeTruthy();
  }, 30_000);

  it('出错时 stdout 不混入非 JSON 文本', async () => {
    await createFixture();
    const { stdout, stderr } = captureConsole();

    const code = await runEvalCompare({
      action: 'compare',
      skill: 'foo',
      runs: '0',
      yes: true,
      json: true,
    });

    expect(code).toBe(1);
    expect(stdout).toEqual([]);
    expect(stderr.join('\n')).toContain('--runs 必须是正整数');
  }, 30_000);
});
