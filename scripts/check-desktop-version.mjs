#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export function readCargoVersion(text) {
  const packageSection = text.split(/^\[/m).find((section) => section.startsWith('package]'));
  if (!packageSection) throw new Error('Cargo.toml 中未找到 [package] 段');
  const match = packageSection.match(/^version\s*=\s*"([^"]+)"/m);
  if (!match) throw new Error('Cargo.toml 的 [package] 段缺少 version');
  return match[1];
}

export function readTauriVersion(text) {
  let config;
  try {
    config = JSON.parse(text);
  } catch (error) {
    throw new Error(`tauri.conf.json 解析失败：${error.message}`);
  }
  if (typeof config.version !== 'string' || !config.version) {
    throw new Error('tauri.conf.json 缺少 version');
  }
  return config.version;
}

export function assertVersionsMatch(cargoVersion, tauriVersion) {
  if (cargoVersion !== tauriVersion) {
    throw new Error(
      `桌面端版本不一致：Cargo.toml=${cargoVersion}，tauri.conf.json=${tauriVersion}。发布前必须同步。`,
    );
  }
  return cargoVersion;
}

function main() {
  const cargoPath = resolve(process.argv[2] ?? 'src/apps/desktop/src-tauri/Cargo.toml');
  const tauriPath = resolve(process.argv[3] ?? 'src/apps/desktop/src-tauri/tauri.conf.json');
  const cargoVersion = readCargoVersion(readFileSync(cargoPath, 'utf8'));
  const tauriVersion = readTauriVersion(readFileSync(tauriPath, 'utf8'));
  const version = assertVersionsMatch(cargoVersion, tauriVersion);
  console.log(`桌面端版本一致：${version}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}