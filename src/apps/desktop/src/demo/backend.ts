/**
 * 演示模式后端：给浏览器（Playwright 截图）一套内存虚拟文件系统与假数据，
 * 替代 Tauri 的 invoke 命令。只有 VITE_DEMO=1 时由 api/fs.ts 动态加载，
 * 正式桌面端构建不会走到这里。数据全部为虚构内容，不读取真实用户目录。
 */
import {
  discoverInstances,
  scanInstances,
  type FileSystemReader,
  type FsEntry,
  type PlatformEnv,
} from '@manage-skills/core';

export const DEMO_HOME = 'C:\\demo-home';

const MANAGE_DIR = `${DEMO_HOME}\\.manage-skills`;
const INDEX_PATH = `${MANAGE_DIR}\\index.json`;
const VECTORS_DIR = `${MANAGE_DIR}\\vectors`;

/** 固定时间，保证截图可重复。 */
const FIXED_MTIME = Date.parse('2026-12-07T05:56:00.000Z');
const INDEX_GENERATED_AT = '2026-12-07T05:56:12.212Z';

type DemoNode =
  | { kind: 'dir'; path: string }
  | { kind: 'file'; path: string; text: string };

const nodes = new Map<string, DemoNode>();
const encoder = new TextEncoder();

function normalize(path: string): string {
  return path.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
}

function parentOf(path: string): string {
  const index = path.lastIndexOf('\\');
  return index > 0 ? path.slice(0, index) : '';
}

function addDir(path: string): void {
  const windows = path.replace(/\//g, '\\');
  const key = normalize(windows);
  if (nodes.has(key)) return;
  nodes.set(key, { kind: 'dir', path: windows });
  const parent = parentOf(windows);
  if (parent && normalize(parent) !== key) addDir(parent);
}

function addFile(path: string, text: string): void {
  const windows = path.replace(/\//g, '\\');
  addDir(parentOf(windows));
  nodes.set(normalize(windows), { kind: 'file', path: windows, text });
}

function baseNameOf(path: string): string {
  const index = path.lastIndexOf('\\');
  return index >= 0 ? path.slice(index + 1) : path;
}

function addSkill(
  agent: string,
  name: string,
  description: string,
  body: string,
  version = '1.0.0',
): void {
  addFile(
    `${DEMO_HOME}\\.${agent}\\skills\\${name}\\SKILL.md`,
    `---\nname: ${name}\ndescription: ${description}\nversion: ${version}\n---\n\n${body}\n`,
  );
}

const releaseNotesA = `# 发布说明生成

根据提交记录整理面向用户的发布说明。

## 步骤

1. 读取上一个版本之后的提交。
2. 按「新功能 / 修复 / 其他」分组。
3. 输出 Markdown 列表，不包含内部工单号。`;

const releaseNotesB = `# 发布说明生成

从提交记录生成发布说明，面向用户。

## 步骤

1. 拉取两个 tag 之间的提交。
2. 归类为功能、修复与文档更新。
3. 每条一行，去掉内部链接。`;

const apiDocBody = `# 接口文档

根据 OpenAPI 定义生成 Markdown 接口文档。

- 每个接口一节。
- 列出请求参数与响应示例。
- 标注必填字段。`;

addSkill('claude', 'pdf-toolkit', '提取与合并 PDF 文档，批量导出文本。', `# PDF 工具

支持拆分、合并、提取文本与页面截图。

## 用法

- 合并：按文件名顺序拼接。
- 提取：逐页导出为 UTF-8 文本。
- 截图：默认 150 DPI。`, '1.2.0');

addSkill('claude', 'csv-cleaner', '清洗 CSV 数据：去重、补全缺失列、统一编码。', `# CSV 清洗

读取 CSV 后输出规范化结果。

1. 统一为 UTF-8。
2. 去除完全重复的行。
3. 缺失列用空字符串补齐。`);

addSkill('claude', 'release-notes', '根据提交记录生成发布说明。', releaseNotesA, '1.1.0');
addSkill('claude', 'changelog', '按提交记录生成变更清单。', releaseNotesB);
addSkill('claude', 'api-doc-writer', '把接口定义整理成 Markdown 文档。', apiDocBody);
addSkill('claude', 'sql-formatter', '格式化 SQL 并对齐子句。', `# SQL 格式化

把单行 SQL 展开为多行。

1. 关键字大写。
2. 每个子句单独一行。
3. 子查询缩进两格。`);

// 故意写坏 frontmatter，用于演示 invalid 审计
addFile(
  `${DEMO_HOME}\\.claude\\skills\\broken-skill\\SKILL.md`,
  '---\nname: broken-skill\ndescription: [未闭合的列表\n---\n\n正文\n',
);

addSkill('cursor', 'release-notes', '根据提交记录生成发布说明。', releaseNotesB, '1.1.0');
addSkill('cursor', 'api-doc-writer', '把接口定义整理成 Markdown 文档。', apiDocBody);
addSkill('cursor', 'sql-linter', '检查 SQL 语句的常见问题。', `# SQL 格式检查

把单行 SQL 展开为多行并检查常见问题。

1. 关键字大写。
2. 每个子句单独一行。
3. 子查询缩进两格。`);
addSkill('cursor', 'code-reviewer', '审查代码变更并给出改进建议。', `# 代码审查

对变更做一次结构化审查。

- 先看行为正确性，再看可读性。
- 每条意见给出文件与行号。`);
addSkill('cursor', 'pdf-reader', '读取 PDF 页面并提取关键信息。', `# PDF 读取

逐页读取 PDF 并提取标题与正文。

1. 先提取目录页。
2. 再按章节切片。
3. 输出纯文本。`);

addSkill('codex', 'commit-helper', '生成规范的 commit message。', `# 提交信息

根据暂存区变更生成 commit message。

- 标题不超过 50 字。
- 正文说明动机与影响。`);
addSkill('hermes', 'data-profiler', '统计数据集字段分布与空值率。', `# 数据画像

读取表格后输出字段统计。

- 数值列给出均值与分位数。
- 文本列给出长度分布。
- 统计空值率。`);

// 只读资源：指令 / 记忆 / MCP / Hooks / 子代理
addFile(`${DEMO_HOME}\\.claude\\CLAUDE.md`, '# 工作约定\n\n- 回复使用中文。\n- 修改前先说明影响面。\n');
addFile(`${DEMO_HOME}\\.claude\\settings.json`, '{\n  "hooks": {\n    "PreToolUse": []\n  }\n}\n');
addFile(`${DEMO_HOME}\\.claude.json`, '{\n  "mcpServers": {\n    "filesystem": { "command": "npx" }\n  }\n}\n');
addFile(`${DEMO_HOME}\\.claude\\commands\\review.md`, '# /review\n\n审查当前改动并输出问题清单。\n');
addFile(`${DEMO_HOME}\\.claude\\commands\\deploy.md`, '# /deploy\n\n按环境发布构建产物。\n');
addFile(`${DEMO_HOME}\\.claude\\commands\\migrate.md`, '# /migrate\n\n生成数据库迁移脚本。\n');
addFile(`${DEMO_HOME}\\.claude\\agents\\reviewer.md`, '# 审查子代理\n\n只读审查，输出带行号的建议。\n');

addFile(`${DEMO_HOME}\\.cursor\\rules\\style.mdc`, '# 代码风格\n\n统一两空格缩进。\n');
addFile(`${DEMO_HOME}\\.cursor\\rules\\testing.md`, '# 测试约定\n\n新增行为必须补测试。\n');
addFile(`${DEMO_HOME}\\.cursor\\commands\\build.md`, '# /build\n\n编译并运行测试。\n');
addFile(`${DEMO_HOME}\\.cursor\\mcp.json`, '{\n  "mcpServers": {\n    "browser": { "command": "npx" }\n  }\n}\n');
addFile(`${DEMO_HOME}\\.cursor\\hooks.json`, '{\n  "version": 1\n}\n');
addFile(`${DEMO_HOME}\\.cursor\\agents\\planner.md`, '# 规划子代理\n\n拆分任务并给出执行顺序。\n');

addFile(`${DEMO_HOME}\\.codex\\AGENTS.md`, '# Codex 约定\n\n优先给出可运行的命令。\n');
addFile(`${DEMO_HOME}\\.codex\\prompts\\explain.md`, '# /explain\n\n解释这段代码的作用。\n');
addFile(`${DEMO_HOME}\\.codex\\config.toml`, 'model = "gpt-5"\n');
addFile(`${DEMO_HOME}\\.codex\\hooks.json`, '{}\n');

addFile(`${DEMO_HOME}\\.hermes\\memories\\notes.md`, '# 备注\n\n周报模板放在共享盘。\n');
addFile(`${DEMO_HOME}\\.hermes\\config.yaml`, 'name: hermes\n');

// 数据目录：空备份目录、一个假的向量索引（设置页据此显示维度 512）
addDir(`${MANAGE_DIR}\\backups`);
addFile(`${VECTORS_DIR}\\local-bge-small-zh-v1.5-512.jsonl`, '');

function readDirDemo(path: string): FsEntry[] {
  const key = normalize(path);
  if (nodes.get(key)?.kind !== 'dir') throw new Error(`目录不存在：${path}`);
  const prefix = `${key}\\`;
  const seen = new Map<string, FsEntry>();
  for (const [childKey, child] of nodes) {
    if (!childKey.startsWith(prefix)) continue;
    const rest = childKey.slice(prefix.length);
    if (!rest) continue;
    // 取直接子项的原始大小写：SKILL.md 等文件名必须保留真实大小写
    const directKey = rest.includes('\\') ? `${prefix}${rest.split('\\')[0]}` : childKey;
    const direct = nodes.get(directKey) ?? child;
    const name = baseNameOf(direct.path);
    const isDirectory = direct.kind === 'dir';
    if (!seen.has(name)) seen.set(name, { name, isFile: !isDirectory, isDirectory });
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
}

interface DemoStat {
  size: number;
  mtimeMs: number;
  isFile: boolean;
  isDirectory: boolean;
  isSymlink: boolean;
}

function statDemo(path: string): DemoStat | null {
  const node = nodes.get(normalize(path));
  if (!node) return null;
  if (node.kind === 'dir') {
    return { size: 0, mtimeMs: FIXED_MTIME, isFile: false, isDirectory: true, isSymlink: false };
  }
  return {
    size: encoder.encode(node.text).length,
    mtimeMs: FIXED_MTIME,
    isFile: true,
    isDirectory: false,
    isSymlink: false,
  };
}

let indexPromise: Promise<string> | null = null;

/** 用 core 的真实扫描逻辑，从虚拟文件系统生成索引 JSON。 */
function readIndexJson(): Promise<string> {
  indexPromise ??= (async () => {
    const env: PlatformEnv = { platform: 'win32', homedir: DEMO_HOME, pathExists: () => true };
    const records = await scanInstances(reader, discoverInstances(env, {}));
    const index = {
      schemaVersion: 1,
      generatedAt: INDEX_GENERATED_AT,
      skills: records,
    };
    return `${JSON.stringify(index, null, 2)}\n`;
  })();
  return indexPromise;
}

async function readTextDemo(path: string): Promise<string> {
  if (normalize(path) === normalize(INDEX_PATH)) return readIndexJson();
  const node = nodes.get(normalize(path));
  if (!node || node.kind !== 'file') throw new Error(`文件不存在：${path}`);
  return node.text;
}

const reader: FileSystemReader = {
  async readFile(path) {
    return encoder.encode(await readTextDemo(path));
  },
  readTextFile: (path) => readTextDemo(path),
  readDir: async (path) => readDirDemo(path),
  stat: async (path) => statDemo(path),
};

const APP_PATHS = {
  home: DEMO_HOME,
  manageSkillsDir: MANAGE_DIR,
  index: INDEX_PATH,
  similarity: `${MANAGE_DIR}\\similarity.json`,
  history: `${MANAGE_DIR}\\history`,
  config: `${MANAGE_DIR}\\config.json`,
  desktopSettings: `${MANAGE_DIR}\\desktop-settings.json`,
  version: '0.2.0',
};

function requirePath(args: Record<string, unknown>): string {
  const value = args.path;
  if (typeof value !== 'string' || value.length === 0) throw new Error('演示模式：缺少路径参数');
  return value;
}

/** 演示模式的 invoke 实现：读操作走虚拟文件系统，写操作全部为空操作。 */
export async function invokeDemo<T>(
  command: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  switch (command) {
    case 'app_paths':
      return APP_PATHS as T;
    case 'list_wsl_distros':
    case 'list_allowed_roots':
      return [] as T;
    case 'read_dir':
      return readDirDemo(requirePath(args)) as T;
    case 'stat':
      return statDemo(requirePath(args)) as T;
    case 'realpath':
      return normalize(requirePath(args)) as T;
    case 'read_file_bytes':
      return Array.from(encoder.encode(await readTextDemo(requirePath(args)))) as T;
    case 'read_text_file':
      return (await readTextDemo(requirePath(args))) as T;
    case 'read_text_file_preview': {
      const text = await readTextDemo(requirePath(args));
      return { text, truncated: false, size: encoder.encode(text).length } as T;
    }
    case 'pick_hub_dir':
    case 'pick_translation_file':
      // 演示模式没有系统原生选择器，按取消处理
      return null as T;
    case 'embedding_key_get':
      return null as T;
    case 'write_text_file_exclusive':
      return true as T;
    case 'copy_dir':
      return { files: 0 } as T;
    case 'read_translation_file':
      throw new Error('演示模式：译文文件不存在');
    case 'git_status':
    case 'git_source_clone':
    case 'git_source_pull':
    case 'git_source_head':
    case 'git_source_diff':
      throw new Error('演示模式不访问 git');
    default:
      // 写操作（写入/建目录/删除/授权）在演示中不落盘
      return undefined as T;
  }
}