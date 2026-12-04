import { defineConfig } from 'tsup';

export default defineConfig({
  entry: { cli: 'src/cli.ts' },
  outDir: '../../../dist',
  format: ['esm'],
  target: 'node20',
  platform: 'node',
  clean: true,
  sourcemap: true,
  // CLI 发布产物必须自包含：commander 与 yaml 直接打进 dist/cli.js，
  // 否则根 package.json 不声明依赖时 npx 会因找不到模块直接崩溃。
  noExternal: ['@manage-skills/core', 'commander', 'yaml'],
  alias: {
    '@manage-skills/core': '../../packages/core/src/index.ts',
  },
  banner: {
    js: [
      '#!/usr/bin/env node',
      "import { createRequire as __createRequire } from 'node:module';",
      'const require = __createRequire(import.meta.url);',
    ].join('\n'),
  },
});