import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { delimiter, extname, isAbsolute, join, normalize } from 'node:path';
import type { EvalCommandOutput, EvalRunnerInput } from '@manage-skills/core';

const DEFAULT_PATHEXT = '.COM;.EXE;.BAT;.CMD';
const MAX_ARGV_PROMPT_CHARS = 20_000;
const CMD_META_CHARS = /([()\][%!^"`<>&|;, *?])/g;

/** 生成候选可执行路径：Windows 优先带 PATHEXT 扩展名，避免命中不能直接执行的 shim。 */
export function resolveExecutableCandidates(
  command: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): string[] {
  const hasSeparator = command.includes('/') || command.includes('\\') || isAbsolute(command);
  const pathext =
    platform === 'win32'
      ? (env['PATHEXT'] ?? DEFAULT_PATHEXT).split(';').filter(Boolean)
      : [];

  const names = (base: string): string[] => {
    if (extname(base)) return [base];
    return platform === 'win32' ? [...pathext.map((ext) => `${base}${ext}`), base] : [base];
  };

  if (hasSeparator) return names(command);

  const dirs = (env['PATH'] ?? '').split(delimiter).filter(Boolean);
  return dirs.flatMap((dir) => names(join(dir, command)));
}

/** 解析出真实可执行文件路径；找不到时报错并指出配置字段。 */
export async function resolveExecutable(
  command: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): Promise<string> {
  for (const candidate of resolveExecutableCandidates(command, env, platform)) {
    try {
      const info = await stat(candidate);
      if (info.isFile()) return candidate;
    } catch {
      // 继续尝试下一个候选
    }
  }
  throw new Error(
    `找不到可执行文件：${command}（可在 ~/.manage-skills/config.json 的 evalRunner.command 中配置）`,
  );
}

/** 宽松解析外部 CLI 输出：优先读 JSON 结果，失败时把原文当文本。 */
export function parseRunnerOutput(stdout: string, durationMs: number): EvalCommandOutput {
  const trimmed = stdout.trim();
  const base: EvalCommandOutput = { text: trimmed, timedOut: false, durationMs };
  if (!trimmed) return base;

  try {
    const data: unknown = JSON.parse(trimmed);
    if (typeof data !== 'object' || data === null || Array.isArray(data)) return base;
    const record = data as Record<string, unknown>;
    const usage =
      typeof record['usage'] === 'object' && record['usage'] !== null
        ? (record['usage'] as Record<string, unknown>)
        : {};

    return {
      text: typeof record['result'] === 'string' ? record['result'] : trimmed,
      timedOut: false,
      durationMs,
      ...(typeof record['total_cost_usd'] === 'number'
        ? { costUsd: record['total_cost_usd'] }
        : {}),
      ...(typeof usage['input_tokens'] === 'number' ? { inputTokens: usage['input_tokens'] } : {}),
      ...(typeof usage['output_tokens'] === 'number' ? { outputTokens: usage['output_tokens'] } : {}),
      ...(record['is_error'] === true
        ? {
            error:
              typeof record['result'] === 'string' && record['result'].trim()
                ? record['result']
                : '执行返回错误',
          }
        : {}),
    };
  } catch {
    return base;
  }
}

function escapeCmdCommand(value: string): string {
  return value.replace(CMD_META_CHARS, '^$1');
}

function escapeCmdArgument(value: string, doubleEscape: boolean): string {
  let arg = value.replace(/(\\*)"/g, '$1$1\\"');
  arg = arg.replace(/(\\*)$/, '$1$1');
  arg = `"${arg}"`;
  arg = arg.replace(CMD_META_CHARS, '^$1');
  if (doubleEscape) arg = arg.replace(CMD_META_CHARS, '^$1');
  return arg;
}

/** Windows 下通过 cmd.exe /d /s /c 启动 .cmd/.bat，并按 cmd 规则转义参数。 */
export function buildWindowsCmdInvocation(
  executable: string,
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
): { file: string; args: string[]; windowsVerbatimArguments: true } {
  const normalized = normalize(executable);
  const doubleEscape = /node_modules[\\/]\.bin[\\/][^\\/]+\.cmd$/i.test(normalized);
  const command = escapeCmdCommand(normalized);
  const escapedArgs = args.map((arg) => escapeCmdArgument(arg, doubleEscape));
  const shellCommand = [command, ...escapedArgs].join(' ');
  return {
    file: env['ComSpec'] || 'cmd.exe',
    args: ['/d', '/s', '/c', `"${shellCommand}"`],
    windowsVerbatimArguments: true,
  };
}

export interface RunCommandOptions {
  cwd: string;
  prompt: string;
  timeoutMs: number;
  /** 提示词传入方式，默认 stdin，避免 Windows 命令行长度与 `-` 前缀问题 */
  input?: EvalRunnerInput;
}

interface ExecFileResult {
  stdout: string;
}

function execFileWithInput(
  file: string,
  args: string[],
  options: {
    cwd: string;
    timeout: number;
    maxBuffer: number;
    windowsHide: boolean;
    windowsVerbatimArguments?: boolean;
    encoding: 'utf8';
  },
  input: string | undefined,
): Promise<ExecFileResult> {
  return new Promise((resolve, reject) => {
    const child = execFile(file, args, options, (error, stdout) => {
      if (error) {
        (error as { stdout?: string }).stdout = stdout;
        reject(error);
        return;
      }
      resolve({ stdout });
    });
    if (input !== undefined) {
      child.stdin?.on('error', () => {
        // 进程提前退出时忽略 EPIPE，执行结果由退出码与 stderr 决定
      });
      child.stdin?.end(input);
    } else {
      child.stdin?.end();
    }
  });
}

/**
 * 执行外部 CLI。
 * - 默认通过 stdin 传 prompt（完整提示词不占命令行、不会被当选项）；
 * - argv 模式限制提示词长度，`-` 开头时补 `--` 分隔；
 * - Windows 上 .cmd/.bat 通过 cmd.exe 启动，避免 Node 直接 spawn 报 EINVAL。
 */
export async function runCommand(
  executable: string,
  args: string[],
  options: RunCommandOptions,
): Promise<EvalCommandOutput> {
  const startedAt = Date.now();
  const inputMode = options.input ?? 'stdin';
  const commandArgs = [...args];
  let stdinInput: string | undefined;
  if (inputMode === 'stdin') {
    stdinInput = options.prompt;
  } else {
    if (options.prompt.length > MAX_ARGV_PROMPT_CHARS) {
      return {
        text: '',
        timedOut: false,
        durationMs: Date.now() - startedAt,
        error: `提示词长度 ${options.prompt.length} 字符，超过 argv 模式上限 ${MAX_ARGV_PROMPT_CHARS}；请改用 stdin 模式`,
      };
    }
    if (options.prompt.startsWith('-') && commandArgs[commandArgs.length - 1] !== '--') {
      commandArgs.push('--');
    }
    commandArgs.push(options.prompt);
  }

  const isWindowsCmd =
    process.platform === 'win32' && /\.(?:cmd|bat)$/i.test(executable);
  let spawnFile = executable;
  let spawnArgs = commandArgs;
  let windowsVerbatimArguments: boolean | undefined;
  if (isWindowsCmd) {
    const invocation = buildWindowsCmdInvocation(executable, commandArgs);
    spawnFile = invocation.file;
    spawnArgs = invocation.args;
    windowsVerbatimArguments = invocation.windowsVerbatimArguments;
  }

  try {
    const { stdout } = await execFileWithInput(
      spawnFile,
      spawnArgs,
      {
        cwd: options.cwd,
        timeout: options.timeoutMs,
        maxBuffer: 16 * 1024 * 1024,
        windowsHide: true,
        encoding: 'utf8',
        ...(windowsVerbatimArguments ? { windowsVerbatimArguments } : {}),
      },
      stdinInput,
    );
    return parseRunnerOutput(stdout, Date.now() - startedAt);
  } catch (error) {
    const detail = error as {
      stdout?: string;
      killed?: boolean;
      signal?: string;
      code?: number | string;
      message: string;
    };
    const durationMs = Date.now() - startedAt;
    if (detail.killed || detail.signal === 'SIGTERM') {
      return { ...parseRunnerOutput(detail.stdout ?? '', durationMs), timedOut: true };
    }
    const parsed = parseRunnerOutput(detail.stdout ?? '', durationMs);
    return {
      ...parsed,
      ...(typeof detail.code === 'number' ? { exitCode: detail.code } : {}),
      error: detail.message,
    };
  }
}
