/** Agent 标识：MVP 支持的四家，外加用户自定义扫描根。 */
export type AgentId = 'claude-code' | 'cursor' | 'codex' | 'hermes' | 'custom';

/** 资源类型：技能与指令参与同步，其余只读展示。 */
export type ResourceType = 'skill' | 'command' | 'memory' | 'mcp' | 'hook' | 'subagent';

/** 运行平台。 */
export type SupportedPlatform = 'win32' | 'darwin' | 'linux';

/** 实例来源：本机系统，或 WSL 桥接的 Windows 侧目录。 */
export type InstanceOs = 'windows' | 'macos' | 'linux' | 'wsl' | 'windows-wsl-bridge';

/** 调用方注入的运行环境（core 不直接读系统信息与文件系统）。 */
export interface PlatformEnv {
  platform: SupportedPlatform;
  /** 当前用户主目录（绝对路径） */
  homedir: string;
  /** 是否运行在 WSL 中 */
  isWsl?: boolean;
  /** WSL 场景下探测到的 Windows 用户目录（如 /mnt/c/Users/dev） */
  windowsHome?: string;
  /** 桌面端探测到的 WSL 用户 home 目录（如 `\\wsl$\Ubuntu\home\dev`），按 WSL 只读实例发现 */
  wslHomes?: string[];
  /** 路径是否存在（IO 由调用方注入） */
  pathExists(path: string): boolean;
  /** 列出目录下的子目录名（用于 Hermes profiles 之类需要枚举的场景） */
  listDir?(path: string): string[];
}

/** 一个 agent 实例：某 agent 在某个根目录下的技能集合。 */
export interface AgentInstance {
  id: string;
  agent: AgentId;
  /** 技能根目录的绝对路径 */
  root: string;
  scope: 'global' | 'project' | 'user-config';
  os: InstanceOs;
}

/** 索引条目中记录的状态标记。 */
export type SkillState = 'ok' | 'invalid' | 'stale';

/** 用户在 config.json 中追加的扫描根。 */
export interface ScanRootConfig {
  path: string;
  agent?: AgentId;
  label?: string;
}

/** 评测提示词传入方式：stdin（默认，避免 argv 长度与选项解析问题）或 argv。 */
export type EvalRunnerInput = 'stdin' | 'argv';

/** 评测执行器配置：命令 + 固定参数 + 提示词传入方式（默认 stdin）。 */
export interface EvalRunnerConfig {
  command?: string;
  args?: string[];
  input?: EvalRunnerInput;
}

/** 相似度偏好：CLI `audit` 与桌面端共享。 */
export interface SimilarityPrefsConfig {
  /** 用户标记「不是重复」的无序对键（由 similarityPairKey 生成） */
  ignoredPairs?: string[];
  /** 展示阈值（0.1~1，缺省 0.6） */
  showThreshold?: number;
}

/** 一个远程技能源仓库。 */
export interface SourceConfig {
  /** 显式 source-id；缺省按 URL 生成 */
  id?: string;
  url: string;
  label?: string;
  enabled?: boolean;
  /** 单源最多索引的技能数，缺省 1000 */
  maxSkills?: number;
}

/** 目标权威仓库：只写本地 clone，由用户手动提交与推送。 */
export interface TargetRepoConfig {
  url: string;
  /** 本地 clone 路径；缺省 `~/.manage-skills/target/<repo-name>` */
  localPath?: string;
}

/** 本机嵌入模型配置。 */
export interface LocalEmbeddingConfig {
  /** 索引键使用的模型名 */
  model?: string;
  /** 模型目录；缺省 `~/.manage-skills/models/<model>` */
  modelDir?: string;
}

/** 远程 OpenAI 兼容嵌入端点配置。 */
export interface RemoteEmbeddingConfig {
  enabled?: boolean;
  baseUrl?: string;
  model?: string;
  /** 凭据管理器中的引用名；实际密钥由宿主解析 */
  apiKeyRef?: string;
  headers?: Record<string, string>;
  /** 是否允许外发技能正文；默认 false，只发名称与描述 */
  sendBody?: boolean;
  batchSize?: number;
}

/** 向量嵌入配置。 */
export interface EmbeddingConfig {
  provider?: 'local' | 'remote';
  local?: LocalEmbeddingConfig;
  remote?: RemoteEmbeddingConfig;
  /** 向量余弦阈值（默认 0.85） */
  vectorThreshold?: number;
  /** 每技能向量 top-k（默认 10） */
  topK?: number;
  /** 每技能候选总数上限（默认 20） */
  maxCandidatesPerSkill?: number;
  /** 批处理大小（默认 16） */
  batchSize?: number;
}

/** `~/.manage-skills/config.json` 的结构。 */
export interface ManageSkillsConfig {
  scanRoots?: ScanRootConfig[];
  /** 需要排除的目录前缀（绝对路径） */
  exclude?: string[];
  /** 评测时拉起的外部 agent CLI（缺省 claude -p --output-format json） */
  evalRunner?: EvalRunnerConfig;
  /** 相似度偏好（双端共享） */
  similarity?: SimilarityPrefsConfig;
  /** 多个只读源仓库 */
  sources?: SourceConfig[];
  /** 目标权威仓库 */
  targetRepo?: TargetRepoConfig;
  /** 向量嵌入配置 */
  embedding?: EmbeddingConfig;
}

/** SKILL.md frontmatter 中会被索引的字段。 */
export interface SkillFrontmatter {
  name?: string;
  description?: string;
  category?: string;
  tags?: string[];
  version?: string;
}

export type SkillStatus = 'ok' | 'invalid';

/** 技能文件无法解析的细分原因。 */
export type SkillErrorKind =
  | 'nul'
  | 'empty'
  | 'encoding'
  | 'yaml'
  | 'frontmatter-missing'
  | 'read-failed'
  | 'symlink-broken';

/** 手工标签的增量记录：有效标签 = (frontmatter 标签 ∪ added) - removed。 */
export interface TagState {
  added: string[];
  removed: string[];
}

/** 扫描得到的一条技能记录（索引条目）。 */
export interface SkillRecord {
  /** `${instanceId}:${relativePath}` */
  id: string;
  instanceId: string;
  agent: AgentId;
  /** 实例根目录 */
  root: string;
  /** SKILL.md 的绝对路径 */
  path: string;
  /** 相对实例根目录的路径 */
  relativePath: string;
  hash: string;
  size: number;
  mtimeMs: number;
  frontmatter: SkillFrontmatter;
  status: SkillStatus;
  error?: string;
  /** 无法解析的细分原因（旧索引可能缺失） */
  errorKind?: SkillErrorKind;
  /** 手工标签增量（由 tag-and-similarity 能力维护） */
  tagState?: TagState;
  /** 分类及其来源（由分类能力维护） */
  category?: {
    value: string;
    source: 'frontmatter' | 'sidecar' | 'suggested';
  };
  /** 源文件已不存在（增量刷新时标记） */
  stale?: boolean;
  /** 落地方式为符号链接（含经链接目录到达的技能） */
  link?: 'symlink';
  /** 符号链接解析后的真实路径 */
  linkTarget?: string;
  /** 符号链接指向的目标不存在 */
  linkBroken?: boolean;
  /** 生成物标记：Magpie 路由索引等工具生成的文件，不参与审计与相似度 */
  generated?: 'magpie-router';
  /** 技能来源：本机 Agent 或只读源仓库 */
  origin?: 'local' | 'source';
  /** 来源仓库的 source-id（origin 为 source 时存在） */
  sourceId?: string;
  /** 来源仓库 URL（origin 为 source 时存在） */
  sourceUrl?: string;
  /** 来源仓库展示名 */
  sourceLabel?: string;
  /** 相对上次确认版本有变化，尚未审阅 */
  unreviewed?: boolean;
  /** 上次确认时的技能目录内容 hash */
  reviewedHash?: string;
  /** 来源仓库声明的许可证 */
  license?: string;
}

/** `~/.manage-skills/index.json` 的结构。 */
export interface ManageSkillsIndex {
  schemaVersion: number;
  generatedAt: string;
  skills: SkillRecord[];
}

/** 版本历史的变更来源。 */
export type HistoryCause = 'scan' | 'sync' | 'bump';

/** 一条技能版本历史记录（只含事实元数据，正文另存为内容寻址快照）。 */
export interface HistoryEntry {
  /** SKILL.md 绝对路径（历史的事实主键） */
  path: string;
  instanceId?: string;
  agent: AgentId;
  /** frontmatter name，用于按名称聚合 */
  name?: string;
  /** 内容 sha256，同时是快照 id */
  hash: string;
  size: number;
  mtimeMs: number;
  version?: string;
  cause: HistoryCause;
  note?: string;
  recordedAt: string;
}

/** 版本升号的递增位。 */
export type VersionBumpKind = 'patch' | 'minor' | 'major';