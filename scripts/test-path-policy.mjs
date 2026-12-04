#!/usr/bin/env node
/** 跨平台运行 path_policy.rs 的 Rust 单元测试（不依赖 Git Bash 的 /tmp）。 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const work = mkdtempSync(join(tmpdir(), 'msk-path-policy-'));
const binary = join(work, process.platform === 'win32' ? 'path-policy-tests.exe' : 'path-policy-tests');

try {
  execFileSync(
    'rustc',
    ['--edition', '2021', '--test', 'src/apps/desktop/src-tauri/src/path_policy.rs', '-o', binary],
    { stdio: 'inherit' },
  );
  execFileSync(binary, { stdio: 'inherit' });
} finally {
  rmSync(work, { recursive: true, force: true });
}