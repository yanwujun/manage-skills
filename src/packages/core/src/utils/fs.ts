export interface FsEntry {
  name: string;
  isFile: boolean;
  isDirectory: boolean;
  /** 条目本身是否为符号链接（isFile / isDirectory 描述跟随后的目标） */
  isSymbolicLink?: boolean;
}

export interface FileStat {
  size: number;
  mtimeMs: number;
  isFile: boolean;
  isDirectory: boolean;
  /** 目标本身是否为符号链接（用于写入前的外指检查） */
  isSymbolicLink?: boolean;
}

/** 只读文件系统能力：扫描与审计只需它。 */
export interface FileSystemReader {
  readFile(path: string): Promise<Uint8Array>;
  readTextFile(path: string): Promise<string>;
  stat(path: string): Promise<FileStat | null>;
  readDir(path: string): Promise<FsEntry[]>;
  /** 不跟随符号链接的状态；不可用时调用方退回 stat */
  lstat?(path: string): Promise<FileStat | null>;
  /** 解析符号链接后的真实路径；不可用或解析失败时返回 null */
  realpath?(path: string): Promise<string | null>;
}

/** 可写文件系统能力：仅索引持久化等少数入口使用。 */
export interface FileSystem extends FileSystemReader {
  writeTextFileAtomic(path: string, content: string): Promise<void>;
  /** 按原始字节原子写入（同步备份/恢复保留非 UTF-8 原文） */
  writeFileAtomic?(path: string, content: Uint8Array): Promise<void>;
  /** 独占创建并写入文件；文件已存在时返回 false，不覆盖原内容 */
  writeTextFileExclusive?(path: string, content: string): Promise<boolean>;
  mkdirp(path: string): Promise<void>;
  removeFile?(path: string): Promise<void>;
  /** 递归删除目录（备份清理等场景使用；实现可选择不提供） */
  removeDir?(path: string): Promise<void>;
  /** 创建符号链接（平台不支持时由实现决定抛错） */
  symlink?(target: string, linkPath: string): Promise<void>;
  readlink?(path: string): Promise<string>;
}