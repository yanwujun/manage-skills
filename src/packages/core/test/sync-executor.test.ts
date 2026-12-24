import { describe, expect, it } from 'vitest';
import {
  buildSyncPlan,
  executeSyncPlan,
  normalizePath,
  pruneSkill,
  restoreBackup,
  sha256Hex,
  utf8Encode,
  type BackupManifest,
  type FileSystem,
  type SkillRecord,
} from '../src/index.js';
import { createMemoryFs } from './helpers/memory-fs.js';

const HUB_SKILL = '/hub/alpha/SKILL.md';
const SPOKE_SKILL = '/home/dev/.claude/skills/alpha/SKILL.md';
const BACKUP_ROOT = '/home/dev/.manage-skills/backups';
const CLAUDE_ROOT = '/home/dev/.claude/skills';
const CURSOR_ROOT = '/home/dev/.cursor/skills';
const CURSOR_SKILL = '/home/dev/.cursor/skills/alpha/SKILL.md';

const content = (name: string, body: string): string =>
  `---\nname: ${name}\ndescription: ${name}\n---\n\n${body}\n`;
const hash = (name: string, body: string): string => sha256Hex(utf8Encode(content(name, body)));

function spoke(body: string): SkillRecord {
  return {
    id: 'claude:alpha/SKILL.md',
    instanceId: 'claude',
    agent: 'claude-code',
    root: '/home/dev/.claude/skills',
    path: SPOKE_SKILL,
    relativePath: 'alpha/SKILL.md',
    hash: hash('alpha', body),
    size: content('alpha', body).length,
    mtimeMs: 1000,
    frontmatter: { name: 'alpha' },
    status: 'ok',
  };
}

function cursorSpoke(body: string): SkillRecord {
  return {
    ...spoke(body),
    id: 'cursor:alpha/SKILL.md',
    instanceId: 'cursor',
    agent: 'cursor',
    root: CURSOR_ROOT,
    path: CURSOR_SKILL,
  };
}

function setup(): ReturnType<typeof createMemoryFs> {
  return createMemoryFs({
    [HUB_SKILL]: content('alpha', '新正文'),
    [SPOKE_SKILL]: content('alpha', '旧正文'),
  });
}

async function planFor(memory: ReturnType<typeof createMemoryFs>) {
  return buildSyncPlan(memory.fs, '/hub', [spoke('旧正文')], {
    selections: { alpha: 'hub' },
  });
}

describe('执行与门禁', () => {
  it('目标不在授权实例目录内时拒绝', async () => {
    const memory = setup();
    const plan = await planFor(memory);
    const report = await executeSyncPlan(memory.fs, plan, {
      backupRoot: BACKUP_ROOT,
      allowedRoots: ['/elsewhere/skills'],
    });
    expect(report.counts.failed).toBe(1);
    expect(report.results[0]?.reason).toContain('不在已授权的实例目录内');
  });

  it('目标位于只读 hub 时拒绝', async () => {
    const memory = setup();
    const plan = await planFor(memory);
    const report = await executeSyncPlan(memory.fs, plan, {
      backupRoot: BACKUP_ROOT,
      readOnlyHubs: ['/home/dev/.claude'],
    });
    expect(report.results[0]?.status).toBe('failed');
  });

  it('目标是符号链接时拒绝覆盖', async () => {
    const memory = setup();
    const plan = await planFor(memory);
    memory.links.set(SPOKE_SKILL, HUB_SKILL);
    const report = await executeSyncPlan(memory.fs, plan, { backupRoot: BACKUP_ROOT });
    expect(report.results[0]?.reason).toContain('符号链接');
    expect(memory.links.get(SPOKE_SKILL)).toBe(HUB_SKILL);
  });
});

describe('hash 复核与幂等', () => {
  it('目标在计划后被修改时跳过', async () => {
    const memory = setup();
    const plan = await planFor(memory);
    memory.files.set(SPOKE_SKILL, content('alpha', '计划后被改'));
    const report = await executeSyncPlan(memory.fs, plan, { backupRoot: BACKUP_ROOT });
    expect(report.results[0]?.status).toBe('skipped');
    expect(report.results[0]?.reason).toContain('目标文件在计划后被修改');
  });

  it('来源在计划后被修改时跳过', async () => {
    const memory = setup();
    const plan = await planFor(memory);
    memory.files.set(HUB_SKILL, content('alpha', 'hub 被改'));
    const report = await executeSyncPlan(memory.fs, plan, { backupRoot: BACKUP_ROOT });
    expect(report.results[0]?.status).toBe('skipped');
    expect(report.results[0]?.reason).toContain('来源文件在计划后被修改');
  });

  it('重复执行同一计划时第二次跳过', async () => {
    const memory = setup();
    const plan = await planFor(memory);
    const first = await executeSyncPlan(memory.fs, plan, { backupRoot: BACKUP_ROOT });
    expect(first.counts.updated).toBe(1);

    const second = await executeSyncPlan(memory.fs, plan, {
      backupRoot: BACKUP_ROOT,
      timestamp: 'second',
    });
    expect(second.results[0]?.status).toBe('skipped');
    expect(second.results[0]?.reason).toContain('已是最新');
  });

  it('锁文件存在时拒绝执行', async () => {
    const memory = setup();
    const plan = await planFor(memory);
    memory.files.set(`${BACKUP_ROOT}/.lock`, 'running');
    await expect(executeSyncPlan(memory.fs, plan, { backupRoot: BACKUP_ROOT })).rejects.toThrow(
      '已有同步任务在执行',
    );
  });

  it('计划条目缺失 targetHash 时失败关闭且不写入、不备份', async () => {
    const memory = setup();
    const plan = await planFor(memory);
    delete (plan.items[0] as unknown as Record<string, unknown>)['targetHash'];
    const report = await executeSyncPlan(memory.fs, plan, { backupRoot: BACKUP_ROOT });
    expect(report.counts.failed).toBe(1);
    expect(report.results[0]?.reason).toContain('targetHash');
    expect(report.backupDir).toBeUndefined();
    expect(memory.files.get(SPOKE_SKILL)).toContain('旧正文');
    expect(memory.files.has(`${BACKUP_ROOT}/.lock`)).toBe(false);
  });

  it('目标已存在但计划 targetHash 为 null 时跳过，不覆盖也不备份', async () => {
    const memory = setup();
    const plan = await planFor(memory);
    plan.items[0]!.targetHash = null;
    const report = await executeSyncPlan(memory.fs, plan, { backupRoot: BACKUP_ROOT });
    expect(report.results[0]?.status).toBe('skipped');
    expect(report.results[0]?.reason).toContain('计划后出现');
    expect(report.backupDir).toBeUndefined();
    expect(memory.files.get(SPOKE_SKILL)).toContain('旧正文');
  });

  it('create 条目在计划后出现目标时跳过，不覆盖现有文件', async () => {
    const memory = createMemoryFs({ [HUB_SKILL]: content('alpha', '新正文') });
    const plan = await buildSyncPlan(memory.fs, '/hub', [], {
      targets: [
        {
          id: 'cursor',
          agent: 'cursor',
          root: CURSOR_ROOT,
          scope: 'global',
          os: 'linux',
        },
      ],
    });
    expect(plan.items[0]?.targetHash).toBeNull();
    memory.files.set(normalizePath(CURSOR_SKILL), content('alpha', '已有内容'));
    const report = await executeSyncPlan(memory.fs, plan, {
      backupRoot: BACKUP_ROOT,
      allowedRoots: [CURSOR_ROOT],
    });
    expect(report.results[0]?.status).toBe('skipped');
    expect(report.results[0]?.reason).toContain('计划后出现');
    expect(report.backupDir).toBeUndefined();
    expect(memory.files.get(CURSOR_SKILL)).toContain('已有内容');
  });

  it('目标在计划后消失且计划含预期 hash 时跳过', async () => {
    const memory = setup();
    const plan = await planFor(memory);
    memory.files.delete(normalizePath(SPOKE_SKILL));
    const report = await executeSyncPlan(memory.fs, plan, { backupRoot: BACKUP_ROOT });
    expect(report.results[0]?.status).toBe('skipped');
    expect(report.results[0]?.reason).toContain('目标在计划后不存在');
    expect(memory.files.has(SPOKE_SKILL)).toBe(false);
  });
});

describe('备份与结果', () => {
  it('覆盖前备份原文件并写 manifest', async () => {
    const memory = setup();
    const plan = await planFor(memory);
    const report = await executeSyncPlan(memory.fs, plan, {
      backupRoot: BACKUP_ROOT,
      timestamp: '2026-11-25_10-00-00',
    });

    expect(report.counts.updated).toBe(1);
    const backupDir = `${BACKUP_ROOT}/2026-11-25_10-00-00`;
    const manifestRaw = memory.files.get(`${backupDir}/manifest.json`);
    expect(manifestRaw).toBeDefined();
    const manifest = JSON.parse(manifestRaw ?? '{}') as BackupManifest;
    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]?.originalPath).toBe(SPOKE_SKILL);
    expect(memory.files.get(manifest.entries[0]!.backupPath)).toContain('旧正文');
  });

  it('新建文件不产生空占位备份', async () => {
    const memory = createMemoryFs({ [HUB_SKILL]: content('alpha', '新正文') });
    const plan = await buildSyncPlan(memory.fs, '/hub', [], {
      targets: [
        {
          id: 'cursor',
          agent: 'cursor',
          root: '/home/dev/.cursor/skills',
          scope: 'global',
          os: 'linux',
        },
      ],
    });
    const report = await executeSyncPlan(memory.fs, plan, {
      backupRoot: BACKUP_ROOT,
      timestamp: 'new-file',
    });

    expect(report.counts.created).toBe(1);
    expect(report.backupDir).toBeUndefined();
    expect(memory.files.has(`${BACKUP_ROOT}/new-file/manifest.json`)).toBe(false);
  });

  it('单条写入失败时其余条目继续', async () => {
    const memory = setup();
    const plan = await planFor(memory);
    const failing: FileSystem = {
      ...memory.fs,
      async writeFileAtomic(path, value) {
        if (path === SPOKE_SKILL) throw new Error('EACCES');
        return memory.fs.writeFileAtomic!(path, value);
      },
    };
    const report = await executeSyncPlan(failing, plan, { backupRoot: BACKUP_ROOT });
    expect(report.counts.failed).toBe(1);
    expect(report.results[0]?.reason).toBe('EACCES');
    expect(memory.files.get(SPOKE_SKILL)).toContain('旧正文');
  });

  it('同一秒连续两次同步使用不同备份目录，首次备份保持完整', async () => {
    const memory = setup();
    const plan = await planFor(memory);
    const now = new Date('2026-12-24T15:39:55Z');
    const first = await executeSyncPlan(memory.fs, plan, { backupRoot: BACKUP_ROOT, now });
    expect(first.counts.updated).toBe(1);
    expect(first.backupDir).toMatch(/\/\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}$/);
    const firstDir = first.backupDir!;

    memory.files.set(normalizePath(SPOKE_SKILL), content('alpha', '旧正文'));
    const second = await executeSyncPlan(memory.fs, plan, { backupRoot: BACKUP_ROOT, now });
    expect(second.counts.updated).toBe(1);
    expect(second.backupDir).toBe(`${firstDir}-2`);

    const firstManifest = JSON.parse(
      memory.files.get(`${firstDir}/manifest.json`) ?? '{}',
    ) as BackupManifest;
    expect(firstManifest.entries).toHaveLength(1);
    expect(memory.files.get(firstManifest.entries[0]!.backupPath)).toContain('旧正文');
    const secondManifest = JSON.parse(
      memory.files.get(`${second.backupDir}/manifest.json`) ?? '{}',
    ) as BackupManifest;
    expect(secondManifest.entries).toHaveLength(1);
  });
});

describe('恢复', () => {
  it('全量恢复写回备份内容', async () => {
    const memory = setup();
    const plan = await planFor(memory);
    await executeSyncPlan(memory.fs, plan, { backupRoot: BACKUP_ROOT, timestamp: 'ts1' });

    const manifest = JSON.parse(
      memory.files.get(`${BACKUP_ROOT}/ts1/manifest.json`) ?? '{}',
    ) as BackupManifest;
    const report = await restoreBackup(memory.fs, `${BACKUP_ROOT}/ts1`, manifest, {
      allowedRoots: [CLAUDE_ROOT],
    });

    expect(report.restored).toBe(1);
    expect(memory.files.get(SPOKE_SKILL)).toContain('旧正文');

    // 恢复前对当前状态做了二次备份
    const preRestore = [...memory.files.keys()].filter((key) => key.includes('/pre-restore/'));
    expect(preRestore.length).toBeGreaterThan(0);
  });

  it('单条恢复只影响指定技能', async () => {
    const memory = setup();
    const plan = await planFor(memory);
    await executeSyncPlan(memory.fs, plan, { backupRoot: BACKUP_ROOT, timestamp: 'ts2' });
    const manifest = JSON.parse(
      memory.files.get(`${BACKUP_ROOT}/ts2/manifest.json`) ?? '{}',
    ) as BackupManifest;

    const report = await restoreBackup(memory.fs, `${BACKUP_ROOT}/ts2`, manifest, {
      allowedRoots: [CLAUDE_ROOT],
      skillName: 'not-exist',
    });
    expect(report.restored).toBe(0);
  });
});

describe('prune', () => {
  it('删除前先备份', async () => {
    const memory = setup();
    const result = await pruneSkill(memory.fs, SPOKE_SKILL, { backupRoot: BACKUP_ROOT });
    expect(result.pruned).toBe(true);
    expect(memory.files.has(SPOKE_SKILL)).toBe(false);
    expect(memory.files.get(result.backupPath ?? '')).toContain('旧正文');
  });

  it('文件不存在时不做任何操作', async () => {
    const memory = createMemoryFs();
    const result = await pruneSkill(memory.fs, '/missing/SKILL.md', { backupRoot: BACKUP_ROOT });
    expect(result.pruned).toBe(false);
  });
});
describe('路径门禁与异常隔离', () => {
  it('拦截解析 .. 后越界的写入目标', async () => {
    const memory = setup();
    const plan = await planFor(memory);
    plan.items[0]!.targetPath = '/home/dev/.claude/skills/../../../outside/SKILL.md';
    const report = await executeSyncPlan(memory.fs, plan, {
      backupRoot: BACKUP_ROOT,
      allowedRoots: [CLAUDE_ROOT],
    });
    expect(report.counts.failed).toBe(1);
    expect(report.results[0]?.reason).toContain('不在已授权的实例目录内');
    expect(memory.files.has('/outside/SKILL.md')).toBe(false);
  });

  it('拦截父目录符号链接逃逸', async () => {
    const memory = createMemoryFs(
      {
        [HUB_SKILL]: content('alpha', '新正文'),
        '/outside/SKILL.md': content('alpha', '外部旧文'),
      },
      { [CLAUDE_ROOT + '/alpha']: '/outside' },
    );
    const plan = await planFor(memory);
    const lstatIgnoringParentLink: FileSystem = {
      ...memory.fs,
      async lstat(path) {
        if (path === SPOKE_SKILL) return null;
        return (await memory.fs.lstat?.(path)) ?? null;
      },
    };
    const report = await executeSyncPlan(lstatIgnoringParentLink, plan, {
      backupRoot: BACKUP_ROOT,
      allowedRoots: [CLAUDE_ROOT],
    });
    expect(report.counts.failed).toBe(1);
    expect(report.results[0]?.reason).toContain('真实路径不在已授权的实例目录内');
    expect(memory.files.get('/outside/SKILL.md')).toContain('外部旧文');
  });

  it('拒绝读取允许根之外的来源路径', async () => {
    const memory = setup();
    const plan = await planFor(memory);
    plan.items[0]!.sourcePath = '/outside/source.md';
    const report = await executeSyncPlan(memory.fs, plan, {
      backupRoot: BACKUP_ROOT,
      allowedRoots: [CLAUDE_ROOT],
    });
    expect(report.counts.failed).toBe(1);
    expect(report.results[0]?.reason).toContain('来源不在已授权的实例目录内');
    expect(memory.files.get(SPOKE_SKILL)).toContain('旧正文');
  });

  it('缺少 lstat/realpath 或独占写能力时 fail-closed', async () => {
    const memory = setup();
    const plan = await planFor(memory);
    const noLstat: FileSystem = { ...memory.fs, lstat: undefined };
    await expect(executeSyncPlan(noLstat, plan, { backupRoot: BACKUP_ROOT })).rejects.toThrow(
      'lstat/realpath',
    );
    const noExclusive: FileSystem = { ...memory.fs, writeTextFileExclusive: undefined };
    await expect(executeSyncPlan(noExclusive, plan, { backupRoot: BACKUP_ROOT })).rejects.toThrow(
      '独占创建',
    );
  });

  it('单条 lstat 异常不中断其余条目且执行后释放锁', async () => {
    const memory = createMemoryFs({
      [HUB_SKILL]: content('alpha', '新正文'),
      [SPOKE_SKILL]: content('alpha', '旧正文'),
      [CURSOR_SKILL]: content('alpha', '旧正文'),
    });
    const plan = await buildSyncPlan(
      memory.fs,
      '/hub',
      [spoke('旧正文'), cursorSpoke('旧正文')],
      { selections: { alpha: 'hub' } },
    );
    const failing: FileSystem = {
      ...memory.fs,
      async lstat(path) {
        if (path === SPOKE_SKILL) throw new Error('EIO');
        return (await memory.fs.lstat?.(path)) ?? null;
      },
    };
    const report = await executeSyncPlan(failing, plan, {
      backupRoot: BACKUP_ROOT,
      allowedRoots: [CLAUDE_ROOT, CURSOR_ROOT],
      lockOwner: 'test-pid',
    });
    expect(report.counts.failed).toBe(1);
    expect(report.counts.updated).toBe(1);
    expect(report.results.find((item) => item.id.includes('cursor'))?.status).toBe('updated');
    expect(memory.files.get(CURSOR_SKILL)).toContain('新正文');
    expect(memory.files.has(`${BACKUP_ROOT}/.lock`)).toBe(false);
  });

  it('备份后立即落盘 manifest，即使目标写入失败也可恢复', async () => {
    const memory = setup();
    const plan = await planFor(memory);
    const failing: FileSystem = {
      ...memory.fs,
      async writeFileAtomic(path, value) {
        if (path === SPOKE_SKILL) throw new Error('EACCES');
        return memory.fs.writeFileAtomic!(path, value);
      },
    };
    const report = await executeSyncPlan(failing, plan, {
      backupRoot: BACKUP_ROOT,
      timestamp: 'partial',
    });
    expect(report.counts.failed).toBe(1);
    const manifestRaw = memory.files.get(`${BACKUP_ROOT}/partial/manifest.json`);
    expect(manifestRaw).toBeDefined();
    const manifest = JSON.parse(manifestRaw ?? '{}') as BackupManifest;
    expect(manifest.entries).toHaveLength(1);
    expect(memory.files.get(manifest.entries[0]!.backupPath)).toContain('旧正文');
  });
});

describe('恢复校验', () => {
  async function synced(ts: string) {
    const memory = setup();
    const plan = await planFor(memory);
    await executeSyncPlan(memory.fs, plan, { backupRoot: BACKUP_ROOT, timestamp: ts });
    const manifest = JSON.parse(
      memory.files.get(`${BACKUP_ROOT}/${ts}/manifest.json`) ?? '{}',
    ) as BackupManifest;
    return { memory, manifest };
  }

  it('拒绝读取备份目录之外的 backupPath', async () => {
    const { memory, manifest } = await synced('v1');
    memory.files.set('/etc/secret', 'secret');
    manifest.entries[0]!.backupPath = '/etc/secret';
    const report = await restoreBackup(memory.fs, `${BACKUP_ROOT}/v1`, manifest, {
      allowedRoots: [CLAUDE_ROOT],
    });
    expect(report.restored).toBe(0);
    expect(report.failed).toBe(1);
    expect(report.results[0]?.reason).toContain('备份文件路径不在备份目录内');
    expect(memory.files.get(SPOKE_SKILL)).toContain('新正文');
  });

  it('拒绝写入允许根之外的 originalPath', async () => {
    const { memory, manifest } = await synced('v2');
    manifest.entries[0]!.originalPath = '/outside/victim.txt';
    const report = await restoreBackup(memory.fs, `${BACKUP_ROOT}/v2`, manifest, {
      allowedRoots: [CLAUDE_ROOT],
    });
    expect(report.failed).toBe(1);
    expect(report.results[0]?.reason).toContain('不在允许根目录内');
    expect(memory.files.has('/outside/victim.txt')).toBe(false);
  });

  it('拒绝覆盖符号链接目标', async () => {
    const { memory, manifest } = await synced('v3');
    memory.links.set(SPOKE_SKILL, HUB_SKILL);
    const report = await restoreBackup(memory.fs, `${BACKUP_ROOT}/v3`, manifest, {
      allowedRoots: [CLAUDE_ROOT],
    });
    expect(report.failed).toBe(1);
    expect(report.results[0]?.reason).toContain('符号链接');
    expect(memory.links.has(SPOKE_SKILL)).toBe(true);
  });

  it('拒绝恢复 hash 不一致的备份', async () => {
    const { memory, manifest } = await synced('v4');
    manifest.entries[0]!.hash = 'bad-hash';
    const report = await restoreBackup(memory.fs, `${BACKUP_ROOT}/v4`, manifest, {
      allowedRoots: [CLAUDE_ROOT],
    });
    expect(report.failed).toBe(1);
    expect(report.results[0]?.reason).toContain('hash');
    expect(memory.files.get(SPOKE_SKILL)).toContain('新正文');
  });

  it('未声明 allowedRoots 时全部条目失败', async () => {
    const { memory, manifest } = await synced('v5');
    const report = await restoreBackup(memory.fs, `${BACKUP_ROOT}/v5`, manifest, {
      allowedRoots: [],
    });
    expect(report.restored).toBe(0);
    expect(report.failed).toBe(1);
    expect(report.results[0]?.reason).toContain('未声明允许恢复');
  });
});

describe('非 UTF-8 与字节级备份', () => {
  // GBK 编码的「中文」：不是有效 UTF-8
  const GBK = Uint8Array.from([0xd6, 0xd0, 0xce, 0xc4]);

  function invalidTargetSetup() {
    const memory = createMemoryFs({
      [HUB_SKILL]: content('alpha', '新正文'),
    });
    memory.files.delete(SPOKE_SKILL);
    memory.binaryFiles.set(normalizePath(SPOKE_SKILL), GBK);
    const record = { ...spoke('旧正文'), hash: sha256Hex(GBK) };
    return { memory, record };
  }

  it('覆盖非 UTF-8 目标时按原始字节备份并可原样恢复', async () => {
    const { memory, record } = invalidTargetSetup();
    const plan = await buildSyncPlan(memory.fs, '/hub', [record], {
      selections: { alpha: 'hub' },
    });
    const report = await executeSyncPlan(memory.fs, plan, {
      backupRoot: BACKUP_ROOT,
      timestamp: 'bytes',
    });

    expect(report.counts.updated).toBe(1);
    const manifest = JSON.parse(
      memory.files.get(`${BACKUP_ROOT}/bytes/manifest.json`) ?? '{}',
    ) as BackupManifest;
    expect(manifest.entries).toHaveLength(1);
    const entry = manifest.entries[0]!;
    expect(entry.hash).toBe(sha256Hex(GBK));
    expect(Array.from(memory.binaryFiles.get(normalizePath(entry.backupPath)) ?? [])).toEqual(
      Array.from(GBK),
    );
    expect(memory.files.get(SPOKE_SKILL)).toContain('新正文');

    const restored = await restoreBackup(memory.fs, `${BACKUP_ROOT}/bytes`, manifest, {
      allowedRoots: [CLAUDE_ROOT],
    });
    expect(restored.restored).toBe(1);
    expect(Array.from(memory.binaryFiles.get(normalizePath(SPOKE_SKILL)) ?? [])).toEqual(
      Array.from(GBK),
    );

    const preRestore = [...memory.files.keys(), ...memory.binaryFiles.keys()].filter((key) =>
      key.includes('/pre-restore/'),
    );
    expect(preRestore.length).toBe(1);
    expect(Array.from(await memory.fs.readFile(preRestore[0]!))).toEqual(
      Array.from(utf8Encode(content('alpha', '新正文'))),
    );
  });

  it('来源不是有效 UTF-8 时记为失败且不中断其他条目', async () => {
    const memory = createMemoryFs({
      [HUB_SKILL]: content('alpha', '新正文'),
      [SPOKE_SKILL]: content('alpha', '旧正文'),
      [CURSOR_SKILL]: content('alpha', '旧正文'),
    });
    const plan = await buildSyncPlan(
      memory.fs,
      '/hub',
      [spoke('旧正文'), cursorSpoke('旧正文')],
      { selections: { alpha: 'hub' } },
    );
    const invalidSource = Uint8Array.from([0xff, 0x00, 0x80]);
    memory.files.delete(normalizePath(HUB_SKILL));
    memory.binaryFiles.set(normalizePath(HUB_SKILL), invalidSource);
    // 保持计划中的来源 hash 与当前内容一致，以命中编码校验
    for (const item of plan.items) item.sourceHash = sha256Hex(invalidSource);
    // 另一条也使用同一来源；只验证第一条失败不抛出 RangeError、第二条继续按流程处理
    const report = await executeSyncPlan(memory.fs, plan, {
      backupRoot: BACKUP_ROOT,
      allowedRoots: [CLAUDE_ROOT, CURSOR_ROOT],
    });
    expect(report.counts.failed).toBe(2);
    expect(report.results.every((entry) => entry.reason?.includes('UTF-8'))).toBe(true);
    expect(memory.files.get(SPOKE_SKILL)).toContain('旧正文');
  });

  it('缺少字节级原子写入能力时 fail-closed', async () => {
    const memory = setup();
    const plan = await planFor(memory);
    const noBytes: FileSystem = { ...memory.fs, writeFileAtomic: undefined };
    await expect(executeSyncPlan(noBytes, plan, { backupRoot: BACKUP_ROOT })).rejects.toThrow(
      '字节级原子写入',
    );
  });
});
