import type { SourceGitRunner } from '@manage-skills/core';
import { gitSourceClone, gitSourceDiff, gitSourceHead, gitSourcePull, gitStatus } from './fs';

/** 桌面端 git 能力：全部经受控 Tauri 命令，固定参数、不经 shell。 */
export const desktopGitRunner: SourceGitRunner = {
  clone: (url, dir) => gitSourceClone(url, dir),
  pull: (dir) => gitSourcePull(dir),
  head: (dir) => gitSourceHead(dir),
  diffNames: (dir, from, to) => gitSourceDiff(dir, from, to),
  status: (dir) => gitStatus(dir),
};