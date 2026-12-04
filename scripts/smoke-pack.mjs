#!/usr/bin/env node
/**
 * 发布包烟测：把 npm pack 产物安装到项目外的干净目录，再实际运行 CLI。
 * 目的是拦住“源码测试全绿、发布包缺运行时依赖”这类只在安装后暴露的问题。
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = process.cwd();
const work = mkdtempSync(join(tmpdir(), 'msk-smoke-'));
const fakeHome = join(work, 'home');
mkdirSync(fakeHome);

const npmExecPath = process.env['npm_execpath'];

function runNpm(args, options = {}) {
  // npm publish --dry-run 会把 npm_config_dry_run 传给孩子进程，导致这里真的不安装。
  // 烟测必须在本地真实安装一次，因此剔除该变量。
  const env = { ...process.env, ...(options.env ?? {}) };
  delete env['npm_config_dry_run'];
  const child = { ...options, env };
  if (npmExecPath) {
    return execFileSync(process.execPath, [npmExecPath, ...args], child);
  }
  return execFileSync('npm', args, {
    ...child,
    shell: process.platform === 'win32',
  });
}

try {
  const packed = JSON.parse(
    runNpm(['pack', '--json', '--pack-destination', work], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }),
  );
  const tarball = join(work, packed[0].filename);

  runNpm(['init', '-y'], { cwd: work, stdio: 'ignore' });
  runNpm(
    ['install', tarball, '--omit=optional', '--ignore-scripts', '--no-audit', '--no-fund'],
    { cwd: work, stdio: 'ignore' },
  );

  const cli = join(work, 'node_modules', 'manage-skills', 'dist', 'cli.js');
  const env = { ...process.env, HOME: fakeHome, USERPROFILE: fakeHome };

  const help = execFileSync(process.execPath, [cli, '--help'], {
    encoding: 'utf8',
    env,
    cwd: work,
  });
  if (!help.includes('manage-skills') || !help.includes('scan')) {
    throw new Error(`--help 输出异常：\n${help}`);
  }

  const version = execFileSync(process.execPath, [cli, '--version'], {
    encoding: 'utf8',
    env,
    cwd: work,
  }).trim();
  if (!/^\d+\.\d+\.\d+/.test(version)) {
    throw new Error(`--version 输出异常：${version}`);
  }

  // 验证 bin 映射真实可用（npm 会规范化 bin 路径，不能只测 dist/cli.js）。
  const binVersion = runNpm(['exec', '--no', '--', 'manage-skills', '--version'], {
    cwd: work,
    encoding: 'utf8',
    env,
  }).trim();
  if (binVersion !== version) {
    throw new Error(`bin 调用异常：期望 ${version}，实际 ${binVersion}`);
  }

  const scan = execFileSync(process.execPath, [cli, 'scan', '--json'], {
    encoding: 'utf8',
    env,
    cwd: work,
  });
  JSON.parse(scan);

  console.log(`smoke ok: manage-skills ${version}（干净目录安装 + help/version/scan）`);
} finally {
  rmSync(work, { recursive: true, force: true });
}