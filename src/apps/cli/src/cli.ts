import { readFileSync } from 'node:fs';
import { Command } from 'commander';
import { runScan } from './commands/scan.js';
import { runClassify } from './commands/classify.js';
import { runAudit } from './commands/audit.js';
import { runDiff } from './commands/diff.js';
import { runSyncApply, runSyncPlan, runSyncRestore } from './commands/sync.js';
import { runTag } from './commands/tag.js';
import { runHistory } from './commands/history.js';
import { runVersionBump } from './commands/version.js';
import { runEvalCompare } from './commands/eval.js';
import { runSource } from './commands/source.js';
import { runPromote } from './commands/promote.js';
import { runTarget } from './commands/target.js';
import { runEmbedding } from './commands/embedding.js';
import { runTranslateExport, runTranslateImport } from './commands/translate.js';
import { runBackupPrune } from './commands/backup.js';

function collect(value: string, previous: string[]): string[] {
  return [...previous, value];
}

interface PackageMeta {
  version: string;
}

function readVersion(): string {
  try {
    const meta = JSON.parse(
      readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
    ) as PackageMeta;
    return meta.version;
  } catch {
    return '0.0.0';
  }
}

const program = new Command();

program
  .name('manage-skills')
  .description('本地优先的 agent 技能治理工具：盘点、分类、审计与 hub 对比')
  .version(readVersion());

program
  .command('scan')
  .description('扫描全部 agent 实例并更新本地索引')
  .option('--cwd <path>', '项目根目录（用于探测项目级技能目录）')
  .option('--prune-stale', '扫描合并后清理索引中的失效（stale）技能记录')
  .option('--json', '输出 JSON 摘要')
  .action(async (options: { cwd?: string; pruneStale?: boolean; json?: boolean }) => {
    process.exitCode = await runScan(options);
  });

program
  .command('classify')
  .description('查看分类统计，或为技能设置分类（classify set <技能> --category <分类>）')
  .argument('[first]', '技能路径/名称，或子命令 set')
  .argument('[second]', '当第一个参数为 set 时的技能路径/名称')
  .option('--category <category>', '要设置的分类')
  .option('--write-frontmatter', '把分类写回 SKILL.md（默认只写索引）')
  .option('--dry-run', '预览分类与 frontmatter 改动，不写盘')
  .action(
    async (
      first: string | undefined,
      second: string | undefined,
      options: { category?: string; writeFrontmatter?: boolean; dryRun?: boolean },
    ) => {
      const target = first === 'set' ? second : first;
      if (first === 'set' && !second) {
        console.error('用法：manage-skills classify set <路径|技能名> --category <分类>');
        process.exitCode = 1;
        return;
      }
      process.exitCode = await runClassify({ target, ...options });
    },
  );

program
  .command('translate')
  .description('管理技能中文译文（translate export --out <file> / translate import <file>）')
  .argument('[action]', 'export 或 import')
  .argument('[file]', 'import 时的译文 JSON 文件')
  .option('--out <file>', 'export 时的输出文件；缺省输出到 stdout')
  .action(
    async (action: string | undefined, file: string | undefined, options: { out?: string }) => {
      if (action === 'export') {
        process.exitCode = await runTranslateExport({ out: options.out });
        return;
      }
      if (action === 'import') {
        if (!file) {
          console.error('用法：manage-skills translate import <译文.json>');
          process.exitCode = 1;
          return;
        }
        process.exitCode = await runTranslateImport(file);
        return;
      }
      console.error('用法：manage-skills translate export [--out <file>] | translate import <file>');
      process.exitCode = 1;
    },
  );

program
  .command('backup')
  .description('管理同步备份（backup prune 保留最近 N 份，默认 50）')
  .argument('[action]', 'prune')
  .option('--keep <n>', '保留最近份数', '50')
  .option('--dry-run', '只列出将删除的备份')
  .option('--json', '输出 JSON')
  .action(
    async (
      action: string | undefined,
      options: { keep?: string; dryRun?: boolean; json?: boolean },
    ) => {
      if (action !== 'prune') {
        console.error('用法：manage-skills backup prune [--keep 50] [--dry-run]');
        process.exitCode = 1;
        return;
      }
      process.exitCode = await runBackupPrune(options);
    },
  );

program
  .command('audit')
  .description('检测漂移、重复、无效与重名冲突')
  .option('--full', '附带差异内容（默认脱敏）')
  .option('--json', '输出 JSON 报告')
  .option('--embedding <mode>', '向量信号：on 或 off')
  .action(async (options: { full?: boolean; json?: boolean; embedding?: string }) => {
    process.exitCode = await runAudit(options);
  });

program
  .command('diff')
  .description('与权威库（本地目录或 git 仓库）对比')
  .requiredOption('--hub <path|url>', '权威库路径：本地路径或远程 URL')
  .option('--format <format>', '输出格式：md 或 json', 'md')
  .option('--full', '附带技能正文（默认脱敏）')
  .action(async (options: { hub: string; format?: string; full?: boolean }) => {
    process.exitCode = await runDiff(options);
  });

program
  .command('history')
  .description('版本历史：列出时间线，或 show / purge 指定技能')
  .argument('[action]', 'show 或 purge（省略则列出全部）')
  .argument('[target]', '技能名或路径')
  .option('--name <name>', '只列出指定技能的历史')
  .option('--json', '输出 JSON')
  .option('--yes', '确认清理（配合 history purge）')
  .action(
    async (
      action: string | undefined,
      target: string | undefined,
      options: { name?: string; json?: boolean; yes?: boolean },
    ) => {
      process.exitCode = await runHistory({ action, target, ...options });
    },
  );

const version = program.command('version').description('版本：显式升号并记录历史');

version
  .command('bump')
  .description('按 patch|minor|major 递增 frontmatter version 并记录 bump 历史')
  .argument('<技能>', '技能名或路径')
  .option('--kind <kind>', 'patch、minor 或 major', 'patch')
  .option('--note <note>', '变更说明，写入历史')
  .option('--yes', '跳过确认')
  .option('--dry-run', '只预览，不写入')
  .action(
    async (
      target: string,
      options: { kind?: string; note?: string; yes?: boolean; dryRun?: boolean },
    ) => {
      process.exitCode = await runVersionBump({ target, ...options });
    },
  );

program
  .command('eval')
  .description('技能评测：compare 对比前后两个版本的效果')
  .argument('[action]', 'compare')
  .argument('[skill]', '技能名')
  .option('--path <path>', '技能路径（同名多路径时必填）')
  .option('--from <ref>', '基线版本号或 hash 前缀（缺省为上一版）')
  .option('--to <ref>', '目标版本号或 hash 前缀（缺省为最新版）')
  .option('--runs <n>', '每个版本每条用例执行次数', '3')
  .option('--keep', '保留临时工作区')
  .option('--yes', '跳过调用量确认')
  .option('--json', '输出 JSON')
  .action(
    async (
      action: string | undefined,
      skill: string | undefined,
      options: {
        path?: string;
        from?: string;
        to?: string;
        runs?: string;
        keep?: boolean;
        yes?: boolean;
        json?: boolean;
      },
    ) => {
      process.exitCode = await runEvalCompare({ action, skill, ...options });
    },
  );

program
  .command('tag')
  .description('标签：查看统计，或 add / remove 标签')
  .argument('[action]', 'add 或 remove（省略则列出统计）')
  .argument('[target]', '技能名或路径')
  .argument('[tags...]', '标签列表')
  .action(async (action: string | undefined, target: string | undefined, tags: string[] | undefined) => {
    process.exitCode = await runTag({ action, target, tags });
  });

const sync = program.command('sync').description('同步：生成计划、执行与恢复');

sync
  .command('plan')
  .description('生成同步计划快照（不写任何技能文件）')
  .requiredOption('--hub <path|url>', '权威库路径：本地路径或远程 URL')
  .option('--direction <direction>', 'push 或 pull', 'push')
  .option('--select <skill=side>', '冲突选边：技能名=hub|spoke|skip（可多次）', collect, [])
  .option('--target <agent>', '仅向指定 agent 生成新技能条目')
  .option('--json', '输出 JSON')
  .action(async (options: { hub: string; direction?: string; select?: string[]; target?: string; json?: boolean }) => {
    process.exitCode = await runSyncPlan(options);
  });

sync
  .command('apply')
  .description('执行计划快照（执行前校验 hash，自动备份）')
  .option('--plan <id|path>', '计划 id 或快照路径')
  .option('--backup-root <dir>', '备份根目录')
  .action(async (options: { plan?: string; backupRoot?: string }) => {
    process.exitCode = await runSyncApply(options);
  });

sync
  .command('restore')
  .description('从备份恢复（恢复前会二次备份当前状态）')
  .requiredOption('--backup <dir>', '备份目录（需包含 manifest.json）')
  .option('--skill <name>', '只恢复指定技能')
  .action(async (options: { backup: string; skill?: string }) => {
    process.exitCode = await runSyncRestore(options);
  });

program
  .command('source')
  .description('源仓库：add / list / pull / review / remove')
  .argument('[action]', 'add、list、pull、review 或 remove', 'list')
  .argument('[target]', 'add 的 git 地址，或其余子命令的 source-id')
  .option('--id <id>', '显式指定 source-id')
  .option('--label <label>', '源仓库展示名')
  .option('--max-skills <n>', '单源最多索引技能数')
  .option('--confirm', '确认首次接入或确认审阅结果')
  .option('--skip <dir>', '审阅时跳过指定相对目录（可多次）', collect, [])
  .option('--json', '输出 JSON')
  .action(
    async (
      action: string | undefined,
      target: string | undefined,
      options: {
        id?: string;
        label?: string;
        maxSkills?: string;
        confirm?: boolean;
        skip?: string[];
        json?: boolean;
      },
    ) => {
      process.exitCode = await runSource({ action, target, ...options });
    },
  );

program
  .command('promote')
  .description('把已审技能提升到目标权威仓库的本地 clone（不 commit / push）')
  .argument('<skill>', '技能名或路径')
  .option('--path <path>', '同名多路径时指定 SKILL.md 绝对路径')
  .option('--json', '输出 JSON')
  .action(async (skill: string, options: { path?: string; json?: boolean }) => {
    process.exitCode = await runPromote({ target: skill, ...options });
  });

program
  .command('target')
  .description('目标权威仓库：set / status')
  .argument('[action]', 'set 或 status', 'status')
  .argument('[url]', 'set 时的 git 地址')
  .option('--path <dir>', '本地 clone 路径')
  .option('--json', '输出 JSON')
  .action(async (action: string | undefined, url: string | undefined, options: { path?: string; json?: boolean }) => {
    process.exitCode = await runTarget({ action, url, ...options });
  });

program
  .command('embedding')
  .description('向量索引：status 或 rebuild')
  .argument('[action]', 'status 或 rebuild', 'status')
  .option('--json', '输出 JSON')
  .action(async (action: string | undefined, options: { json?: boolean }) => {
    process.exitCode = await runEmbedding({ action, ...options });
  });

program.parseAsync(process.argv).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});