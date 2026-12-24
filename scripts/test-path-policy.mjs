#!/usr/bin/env node
/** 跨平台运行 path_policy.rs 与 git_policy.rs 的 Rust 单元测试（不依赖 Git Bash 的 /tmp）。 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const work = mkdtempSync(join(tmpdir(), 'msk-path-policy-'));
const exe = (name) => join(work, process.platform === 'win32' ? `${name}.exe` : name);

try {
  for (const target of [
    { name: 'path-policy-tests', source: 'src/apps/desktop/src-tauri/src/path_policy.rs' },
    { name: 'git-policy-tests', source: 'src/apps/desktop/src-tauri/src/git_policy.rs' },
  ]) {
    const binary = exe(target.name);
    execFileSync('rustc', ['--edition', '2021', '--test', target.source, '-o', binary], {
      stdio: 'inherit',
    });
    execFileSync(binary, { stdio: 'inherit' });
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
