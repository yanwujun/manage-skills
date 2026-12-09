/**
 * 用 Playwright 在浏览器里渲染桌面端界面并生成使用手册截图。
 *
 * - 启动 Vite（VITE_DEMO=1，数据来自 src/apps/desktop/src/demo 的内存虚拟目录）
 * - 固定视口 1296x812、固定时区与主题，保证每轮截图一致
 * - 产物直接覆盖 docs/images/manual/01-overview.png ~ 15-commands.png
 *
 * 容器内运行：.\scripts\shots-in-docker.ps1
 * 本机运行需先安装 Chromium（npx playwright install chromium）。
 */
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');
const port = Number(process.env.SHOTS_PORT ?? 1421);
const baseUrl = `http://127.0.0.1:${port}`;
const outArg = process.argv.indexOf('--out');
const outDir = path.resolve(repoRoot, outArg >= 0 ? process.argv[outArg + 1] : 'docs/images/manual');

const VIEWPORT = { width: 1296, height: 812 };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForServer(url, timeoutMs = 120000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = '';
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
      lastError = `HTTP ${response.status}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await sleep(500);
  }
  throw new Error(`Vite 未在 ${timeoutMs}ms 内就绪：${url}（${lastError}）`);
}

function startVite() {
  const command = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  return spawn(
    command,
    [
      'run',
      'dev',
      '-w',
      '@manage-skills/desktop',
      '--',
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
      '--strictPort',
    ],
    {
      cwd: repoRoot,
      env: { ...process.env, VITE_DEMO: '1', BROWSER: 'none', CI: '1' },
      stdio: 'inherit',
      shell: process.platform === 'win32',
    },
  );
}

async function openApp(browser, theme) {
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: 1,
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    colorScheme: theme,
    reducedMotion: 'reduce',
  });
  await context.addInitScript((value) => {
    try {
      globalThis.localStorage.setItem('manage-skills:theme', value);
    } catch {
      // 存储不可用时保持默认主题
    }
    // 截图专用样式：隐藏滚动条，并展开固定高度的列表，
    // 避免 Linux Chromium 把列表最后一行裁出半透明色带。
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent =
        '::-webkit-scrollbar{width:0;height:0}' +
        'ul.MuiList-root{max-height:none!important;overflow:visible!important}';
      document.head.appendChild(style);
    });
  }, theme);
  const page = await context.newPage();
  // 首次访问会触发 Vite 依赖预构建，给足时间
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 180000 });
  // 初始视图是「技能」，等索引载入完成
  await page.getByText('共 14 条', { exact: false }).first().waitFor({ timeout: 180000 });
  await sleep(300);
  return { context, page };
}

async function nav(page, label) {
  await page.getByText(label, { exact: true }).first().click();
  await sleep(400);
}

async function shot(page, name) {
  // 把指针移到空白处，避免残留 hover/焦点状态影响画面
  await page.mouse.move(640, 780);
  await sleep(600);
  await page.screenshot({ path: path.join(outDir, `${name}.png`) });
  console.log(`saved ${name}.png`);
}

async function main() {
  await mkdir(outDir, { recursive: true });

  const vite = startVite();
  let browser;
  try {
    await waitForServer(baseUrl);
    browser = await chromium.launch();

    const { context, page } = await openApp(browser, 'light');

    await nav(page, '概览');
    await shot(page, '01-overview');

    await nav(page, '技能');
    await shot(page, '02-skills');

    await page.getByText('pdf-toolkit', { exact: true }).first().click();
    await page.getByText(/C:\\demo-home.*pdf-toolkit/).first().waitFor({ timeout: 15000 });
    await shot(page, '03-skill-detail');
    await page.keyboard.press('Escape');

    await nav(page, '审计');
    await shot(page, '04-audit');

    await nav(page, '技能对比');
    await shot(page, '05-compare');

    await nav(page, '相似组');
    await page
      .getByText('正在后台 Worker 计算相似度…')
      .waitFor({ timeout: 15000 })
      .catch(() => undefined);
    await page
      .getByText('正在后台 Worker 计算相似度…')
      .waitFor({ state: 'detached', timeout: 180000 });
    await page.getByText(/向量信号/).first().waitFor({ timeout: 180000 });
    await shot(page, '06-similar');

    await nav(page, '主题分布');
    await page
      .getByText(/已读取 \d+ 个文件/)
      .first()
      .waitFor({ timeout: 120000 })
      .catch(() => undefined);
    await shot(page, '16-insights');

    await nav(page, '差异报告');
    await shot(page, '07-hubdiff');

    await nav(page, '来源审阅');
    await shot(page, '08-sources');

    await nav(page, '同步队列');
    await shot(page, '09-sync');

    await nav(page, '备份');
    await shot(page, '10-backup');

    await nav(page, '设置');
    await page.getByText(/数据目录/).first().waitFor({ timeout: 15000 });
    await shot(page, '11-settings');

    await page.mouse.move(700, 500);
    await page.mouse.wheel(0, 1600);
    await sleep(400);
    await shot(page, '12-settings-more');

    await nav(page, '指令');
    await shot(page, '15-commands');

    await context.close();

    const dark = await openApp(browser, 'dark');
    await nav(dark.page, '设置');
    await dark.page.getByText(/数据目录/).first().waitFor({ timeout: 15000 });
    await shot(dark.page, '13-settings-dark');

    await nav(dark.page, '概览');
    await shot(dark.page, '14-overview-dark');
    await dark.context.close();
  } finally {
    if (browser) await browser.close().catch(() => undefined);
    vite.kill('SIGTERM');
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});