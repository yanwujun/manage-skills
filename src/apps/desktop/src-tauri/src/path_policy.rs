//! 路径策略（纯函数，不依赖 tauri）。
//!
//! 可在 Linux 容器内用 `rustc --test` 独立运行，见根目录 `npm run test:rust`。
//!
//! 约定：
//! - 所有路径先经 `normalize_str` 统一为反斜杠、去除 `\\?\` 前缀、消解 `.` 与 `..`；
//! - 比较一律大小写不敏感（Windows 文件系统语义）；
//! - 读：位于默认 Agent 目录、`~/.manage-skills`、用户授权的扫描根，或 WSL 下的 Agent 目录；
//! - 写/删：位于 `~/.manage-skills` 内，或文件名为 `SKILL.md` 且位于读授权范围内。

pub const AGENT_DIRS: [&str; 4] = [".claude", ".cursor", ".codex", ".hermes"];
pub const MANAGE_DIR: &str = ".manage-skills";
pub const SKILL_FILE: &str = "SKILL.md";

const WSL_PREFIXES: [&str; 2] = ["\\\\wsl$\\", "\\\\wsl.localhost\\"];

enum Kind {
    Unc,
    Drive(String),
    Relative,
}

/// 统一路径形态：反斜杠分隔、去掉 `\\?\` / `\\?\UNC\` 前缀、消解 `.` 与 `..`。
/// 盘符与 UNC 前缀保留；`..` 不能越过盘符或 UNC 根。
pub fn normalize_str(input: &str) -> String {
    let mut s = input.replace('/', "\\");
    if let Some(rest) = s.strip_prefix("\\\\?\\UNC\\") {
        s = format!("\\\\{rest}");
    } else if let Some(rest) = s.strip_prefix("\\\\?\\") {
        s = rest.to_string();
    }

    let (kind, rest) = if let Some(rest) = s.strip_prefix("\\\\") {
        (Kind::Unc, rest.to_string())
    } else if s.len() >= 2 && s.as_bytes()[1] == b':' && s.as_bytes()[0].is_ascii_alphabetic() {
        (Kind::Drive(s[..2].to_string()), s[2..].to_string())
    } else {
        (Kind::Relative, s.clone())
    };
    let absolute = !matches!(kind, Kind::Relative);

    let mut parts: Vec<&str> = Vec::new();
    for segment in rest.split('\\') {
        match segment {
            "" | "." => {}
            ".." => match parts.last() {
                Some(last) if *last != ".." => {
                    parts.pop();
                }
                _ => {
                    if !absolute {
                        parts.push("..");
                    }
                }
            },
            other => parts.push(other),
        }
    }
    let joined = parts.join("\\");

    match kind {
        Kind::Unc => format!("\\\\{joined}"),
        Kind::Drive(drive) => {
            if joined.is_empty() {
                format!("{drive}\\")
            } else {
                format!("{drive}\\{joined}")
            }
        }
        Kind::Relative => joined,
    }
}

fn eq_ci(a: &str, b: &str) -> bool {
    a.eq_ignore_ascii_case(b)
}

fn push_unique(list: &mut Vec<String>, value: String) {
    if !list.iter().any(|item| eq_ci(item, &value)) {
        list.push(value);
    }
}

/// 拼接路径段（base 已规范化时使用）。
pub fn join(base: &str, segment: &str) -> String {
    format!("{}\\{}", base.trim_end_matches('\\'), segment)
}

/// `path` 是否等于 `root` 或位于其下（大小写不敏感，且要求分隔符边界，避免 `.claude-evil` 误判）。
pub fn is_under(path: &str, root: &str) -> bool {
    let root = root.trim_end_matches('\\').to_ascii_lowercase();
    if root.is_empty() {
        return false;
    }
    let path = path.to_ascii_lowercase();
    path == root || path.starts_with(&format!("{root}\\"))
}

fn file_name(path: &str) -> &str {
    path.rsplit('\\').next().unwrap_or("")
}

/// 合并多组授权根（规范化后大小写不敏感去重），用于「桌面设置 ∪ 共享配置」。
pub fn merge_roots(lists: &[Vec<String>]) -> Vec<String> {
    let mut merged: Vec<String> = Vec::new();
    for list in lists {
        for root in list {
            let normalized = normalize_str(root);
            if !normalized.is_empty() {
                push_unique(&mut merged, normalized);
            }
        }
    }
    merged
}

/// 从一组根中移除目标（大小写不敏感）；返回是否真的删除了某项。
pub fn remove_root(roots: &mut Vec<String>, target: &str) -> bool {
    let normalized = normalize_str(target);
    let before = roots.len();
    roots.retain(|item| !eq_ci(item, &normalized));
    roots.len() != before
}

/// 拆分父目录与文件名；无父目录（如盘符根）时返回 None。
pub fn split_parent(path: &str) -> Option<(String, String)> {
    let index = path.rfind('\\')?;
    if index == 0 {
        return None;
    }
    let parent = &path[..index];
    let parent = if parent.ends_with(':') { format!("{parent}\\") } else { parent.to_string() };
    Some((parent, path[index + 1..].to_string()))
}

/// `path` 的父目录是否位于 `root` 下（要求 `path` 至少比 `root` 深一层，拒绝 `root` 本身）。
pub fn parent_is_under(path: &str, root: &str) -> bool {
    let normalized = normalize_str(path);
    let root = normalize_str(root);
    match split_parent(&normalized) {
        Some((parent, _)) => is_under(&normalize_str(&parent), &root),
        None => false,
    }
}

/// 两个路径是否相同或互为父子（任一包含另一）。用于拒绝复制/替换的重叠来源与目标。
pub fn paths_overlap(a: &str, b: &str) -> bool {
    let a = normalize_str(a);
    let b = normalize_str(b);
    is_under(&a, &b) || is_under(&b, &a)
}

/// WSL 下的 Agent 目录：`\\wsl$\<发行版>\home\<用户>\.<agent>` 或 `\\wsl$\<发行版>\root\.<agent>`（含子路径）。
pub fn is_wsl_agent_path(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    let Some(rest) = WSL_PREFIXES.iter().copied().find_map(|prefix| lower.strip_prefix(prefix)) else {
        return false;
    };
    let parts: Vec<&str> = rest.split('\\').filter(|part| !part.is_empty()).collect();
    match parts.as_slice() {
        [_distro, "home", _user, agent, ..] => AGENT_DIRS.contains(agent),
        [_distro, "root", agent, ..] => AGENT_DIRS.contains(agent),
        _ => false,
    }
}

/// `path` 位于 manage 目录下时返回其后续路径段（空表示 manage 根本身）。
fn manage_segments<'a>(path: &'a str, manage_dir: &str) -> Option<Vec<&'a str>> {
    if !is_under(path, manage_dir) {
        return None;
    }
    let root = manage_dir.trim_end_matches('\\');
    let rest = path.get(root.len()..)?.trim_start_matches('\\');
    if rest.is_empty() {
        return Some(Vec::new());
    }
    Some(rest.split('\\').filter(|part| !part.is_empty()).collect())
}

/// 与 core `isSyncBackupName` 一致：以 `YYYY-MM-DD` / `YYYY_MM_DD` / `YYYYMMDD` 开头。
pub fn is_sync_backup_name(name: &str) -> bool {
    let bytes = name.as_bytes();
    let digit = |index: usize| bytes.get(index).map(|b| b.is_ascii_digit()).unwrap_or(false);
    if !(digit(0) && digit(1) && digit(2) && digit(3)) {
        return false;
    }
    let mut index = 4;
    if matches!(bytes.get(index), Some(b'-') | Some(b'_')) {
        index += 1;
    }
    if !(digit(index) && digit(index + 1)) {
        return false;
    }
    index += 2;
    if matches!(bytes.get(index), Some(b'-') | Some(b'_')) {
        index += 1;
    }
    digit(index) && digit(index + 1)
}

/// 单段安全文件名：无路径分隔符、无 Windows 保留字符、非 `.`/`..`。
fn is_safe_segment(segment: &str) -> bool {
    if segment.is_empty() || segment == "." || segment == ".." || segment.ends_with('.') || segment.ends_with(' ') {
        return false;
    }
    segment
        .chars()
        .all(|ch| !ch.is_control() && !matches!(ch, '/' | '\\' | '<' | '>' | ':' | '"' | '|' | '?' | '*'))
}

fn is_hex_hash_file(name: &str) -> bool {
    let Some(stem) = name.strip_suffix(".md") else {
        return false;
    };
    stem.len() == 64 && stem.chars().all(|ch| ch.is_ascii_hexdigit())
}

fn is_allowed_root_file(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    matches!(
        lower.as_str(),
        "config.json"
            | "index.json"
            | "sources-state.json"
            | "audit-suppressions.json"
            | "translations.json"
            | "insight-stopwords.json"
            | "promotions.json"
            | "similarity.json"
            | "history.jsonl"
    )
}

/// manage 内允许 IPC 写入的文件。
pub fn is_allowed_manage_file(path: &str, manage_dir: &str) -> bool {
    let normalized = normalize_str(path);
    let Some(segments) = manage_segments(&normalized, manage_dir) else {
        return false;
    };
    match segments.as_slice() {
        [file] => is_allowed_root_file(file),
        ["backups", ".lock"] => true,
        ["backups", backup, file] => {
            is_sync_backup_name(backup) && is_safe_segment(file)
        }
        ["backups", backup, "pre-restore", stamp, file] => {
            is_sync_backup_name(backup) && is_sync_backup_name(stamp) && is_safe_segment(file)
        }
        ["reports", file] => {
            let lower = file.to_ascii_lowercase();
            is_safe_segment(file)
                && lower.starts_with("hub-diff-")
                && (lower.ends_with(".md") || lower.ends_with(".json"))
        }
        ["vectors", file] => {
            is_safe_segment(file) && !file.starts_with('.') && file.to_ascii_lowercase().ends_with(".jsonl")
        }
        ["blobs", file] => is_safe_segment(file) && is_hex_hash_file(file),
        _ => false,
    }
}

/// manage 内允许 IPC `create_dir` 的目录（含 manage 根）。
pub fn is_allowed_manage_dir(path: &str, manage_dir: &str) -> bool {
    let normalized = normalize_str(path);
    let Some(segments) = manage_segments(&normalized, manage_dir) else {
        return false;
    };
    match segments.as_slice() {
        [] => true,
        ["backups"] | ["reports"] | ["vectors"] | ["blobs"] => true,
        ["backups", backup] => is_sync_backup_name(backup),
        ["backups", backup, "pre-restore"] => is_sync_backup_name(backup),
        ["backups", backup, "pre-restore", stamp] => {
            is_sync_backup_name(backup) && is_sync_backup_name(stamp)
        }
        _ => false,
    }
}

/// 读写授权策略。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Policy {
    roots: Vec<String>,
    manage_dirs: Vec<String>,
    /// 仅允许读取的单个文件（如 `~/.claude.json`，Claude MCP 配置位于主目录根下）
    read_files: Vec<String>,
    /// 只读目录（如 `~/.manage-skills/cache/sources`）：普通写入/删除一律拒绝
    read_only_dirs: Vec<String>,
}

/// 主目录根下、需要只读访问的单文件（相对主目录）。
pub const READ_ONLY_HOME_FILES: [&str; 1] = [".claude.json"];

impl Policy {
    /// 默认授权：`~/.{claude,cursor,codex,hermes}` 与 `~/.manage-skills`，外加用户授权的扫描根。
    pub fn new(home: &str, user_roots: &[String]) -> Policy {
        let home = normalize_str(home);
        let manage = join(&home, MANAGE_DIR);
        let mut roots: Vec<String> = AGENT_DIRS.iter().map(|dir| join(&home, dir)).collect();
        roots.push(manage.clone());
        for root in user_roots {
            push_unique(&mut roots, normalize_str(root));
        }
        let read_files = READ_ONLY_HOME_FILES.iter().map(|name| join(&home, name)).collect();
        let source_cache = join(&join(&manage, "cache"), "sources");
        Policy {
            roots,
            manage_dirs: vec![manage],
            read_files,
            read_only_dirs: vec![source_cache],
        }
    }

    /// 读授权：路径位于任一授权根下，或为 WSL 下的 Agent 目录。
    pub fn can_read(&self, path: &str) -> bool {
        let normalized = normalize_str(path);
        is_wsl_agent_path(&normalized)
            || self.roots.iter().any(|root| is_under(&normalized, root))
            || self.read_files.iter().any(|file| eq_ci(file, &normalized))
    }

    /// 目录写授权：仅允许 `~/.manage-skills` 内（备份、索引、配置等）。
    pub fn can_write_dir(&self, path: &str) -> bool {
        let normalized = normalize_str(path);
        self.manage_dirs.iter().any(|dir| is_under(&normalized, dir))
    }

    /// 文件写/删授权：
    /// - `~/.manage-skills` 内仅放行已知状态文件、同步备份、报告、向量与历史快照；
    /// - 读授权范围内名为 `SKILL.md` 的文件；
    /// - `cache/sources` 等只读目录永远拒绝写入/删除。
    pub fn can_write(&self, path: &str) -> bool {
        let normalized = normalize_str(path);
        if self.read_only_dirs.iter().any(|dir| is_under(&normalized, dir)) {
            return false;
        }
        if self.manage_dirs.iter().any(|dir| is_under(&normalized, dir)) {
            return self
                .manage_dirs
                .iter()
                .any(|dir| is_allowed_manage_file(&normalized, dir));
        }
        self.can_read(&normalized) && eq_ci(file_name(&normalized), SKILL_FILE)
    }

    /// IPC `create_dir` 授权：仅允许 manage 根及已知子目录（备份/pre-restore/报告/向量/历史快照）。
    pub fn can_create_dir(&self, path: &str) -> bool {
        let normalized = normalize_str(path);
        self.manage_dirs
            .iter()
            .any(|dir| is_allowed_manage_dir(&normalized, dir))
    }

    /// IPC `remove_dir` 授权：仅允许同步备份目录本身（`backups/<同步时间戳>`）。
    pub fn can_remove_dir(&self, path: &str) -> bool {
        let normalized = normalize_str(path);
        self.manage_dirs.iter().any(|dir| {
            manage_segments(&normalized, dir)
                .map(|segments| segments.len() == 2 && eq_ci(segments[0], "backups") && is_sync_backup_name(segments[1]))
                .unwrap_or(false)
        })
    }

    /// 独占创建文件：仅允许同步执行锁 `backups/.lock`。
    pub fn can_exclusive_lock(&self, path: &str) -> bool {
        let normalized = normalize_str(path);
        self.manage_dirs.iter().any(|dir| {
            manage_segments(&normalized, dir)
                .map(|segments| segments.len() == 2 && eq_ci(segments[0], "backups") && eq_ci(segments[1], ".lock"))
                .unwrap_or(false)
        })
    }

    /// 把每个授权根（及 `~/.manage-skills`）的真实路径也纳入授权集合。
    /// 用于符号链接/联接解析后的二次校验：根本身是链接时，真实位置同样视为授权。
    /// 根目录可能尚未创建（如首次写入 `~/.manage-skills`），此时按已存在的最深祖先解析
    /// 并拼回尾部，避免 8.3 短路径（如 `RUNNER~1`）与 canonicalize 长路径比较时被误拒。
    pub fn with_aliases(&self, canonicalize: &dyn Fn(&str) -> Option<String>) -> Policy {
        let mut roots = self.roots.clone();
        let mut manage_dirs = self.manage_dirs.clone();
        for root in &self.roots {
            let real = resolve_path(root, canonicalize);
            if self.manage_dirs.iter().any(|dir| eq_ci(dir, root)) {
                push_unique(&mut manage_dirs, real.clone());
            }
            push_unique(&mut roots, real);
        }
        let mut read_only_dirs = self.read_only_dirs.clone();
        for dir in &self.read_only_dirs {
            if let Some(real) = canonicalize(dir) {
                push_unique(&mut read_only_dirs, normalize_str(&real));
            }
        }
        for manage in &manage_dirs {
            let source_cache = join(&join(manage, "cache"), "sources");
            push_unique(&mut read_only_dirs, source_cache);
        }
        // `.claude.json` 跟随主目录真实位置（主目录本身可能是链接/联接），
        // 但不把文件自身的链接目标纳入白名单，避免链接越界读取。
        let mut read_files = self.read_files.clone();
        for file in &self.read_files {
            if let Some((parent, name)) = split_parent(file) {
                if let Some(real) = canonicalize(&parent) {
                    push_unique(&mut read_files, join(&normalize_str(&real), &name));
                }
            }
        }
        Policy {
            roots,
            manage_dirs,
            read_files,
            read_only_dirs,
        }
    }
}

/// 判断路径是否位于 `~/.manage-skills/<subdir>` 下（subdir 用 `/` 分隔）。
pub fn is_under_manage_subdir(path: &str, home: &str, subdir: &str) -> bool {
    let mut root = join(&normalize_str(home), MANAGE_DIR);
    for segment in subdir.split('/').filter(|item| !item.is_empty()) {
        root = join(&root, segment);
    }
    is_under(&normalize_str(path), &root)
}

/// 解析路径中已存在的最深祖先的真实位置，并拼回尚不存在的尾部。
/// 例如 `C:\a\link\new\SKILL.md`，若 `C:\a\link` 实为 `D:\hub`，结果为 `D:\hub\new\SKILL.md`。
pub fn resolve_path(path: &str, canonicalize: &dyn Fn(&str) -> Option<String>) -> String {
    let normalized = normalize_str(path);
    let mut head = normalized.clone();
    let mut tail: Vec<String> = Vec::new();
    loop {
        if !head.is_empty() {
            let probe = if head.ends_with(':') { format!("{head}\\") } else { head.clone() };
            if let Some(real) = canonicalize(&probe) {
                let mut out = normalize_str(&real);
                for segment in tail.iter().rev() {
                    out = join(&out, segment);
                }
                return normalize_str(&out);
            }
        }
        match head.rfind('\\') {
            Some(index) if index > 0 => {
                tail.push(head[index + 1..].to_string());
                head.truncate(index);
            }
            _ => return normalized,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const HOME: &str = "C:\\Users\\dev";

    fn no_links(_: &str) -> Option<String> {
        None
    }

    #[test]
    fn normalize_strips_verbatim_prefix() {
        assert_eq!(normalize_str("\\\\?\\C:\\Users\\dev\\.claude\\skills"), "C:\\Users\\dev\\.claude\\skills");
    }

    #[test]
    fn normalize_restores_unc_from_verbatim_unc() {
        assert_eq!(normalize_str("\\\\?\\UNC\\wsl$\\Ubuntu\\home"), "\\\\wsl$\\Ubuntu\\home");
    }

    #[test]
    fn normalize_resolves_dot_segments_and_slashes() {
        assert_eq!(normalize_str("C:/Users/dev/./.cursor/skills/../skills"), "C:\\Users\\dev\\.cursor\\skills");
        assert_eq!(normalize_str("C:\\..\\..\\Windows"), "C:\\Windows");
    }

    #[test]
    fn default_roots_allow_agent_dirs() {
        let policy = Policy::new(HOME, &[]);
        assert!(policy.can_read("C:\\Users\\dev\\.claude\\skills\\demo\\SKILL.md"));
        assert!(policy.can_read("C:\\Users\\dev\\.cursor\\skills"));
        assert!(policy.can_read("C:\\Users\\dev\\.manage-skills\\index.json"));
    }

    #[test]
    fn home_claude_json_is_read_only_exception() {
        let policy = Policy::new(HOME, &[]);
        assert!(policy.can_read("C:\\Users\\dev\\.claude.json"));
        assert!(!policy.can_write("C:\\Users\\dev\\.claude.json"));
        // 只放行精确文件，不放行主目录下其它文件
        assert!(!policy.can_read("C:\\Users\\dev\\.ssh\\id_rsa"));
        assert!(!policy.can_read("C:\\Users\\dev\\.bashrc"));
    }

    #[test]
    fn matching_is_case_insensitive() {
        let policy = Policy::new(HOME, &[]);
        assert!(policy.can_read("c:\\users\\DEV\\.CLAUDE\\skills\\x"));
    }

    #[test]
    fn rejects_dotdot_escape_from_agent_dir() {
        let policy = Policy::new(HOME, &[]);
        assert!(!policy.can_read("C:\\Users\\dev\\.cursor\\..\\..\\Windows\\win.ini"));
    }

    #[test]
    fn rejects_unrelated_and_sibling_prefix_paths() {
        let policy = Policy::new(HOME, &[]);
        assert!(!policy.can_read("C:\\Windows\\System32"));
        assert!(!policy.can_read("D:\\other"));
        assert!(!policy.can_read("C:\\Users\\dev\\.claude-evil\\x"));
    }

    #[test]
    fn user_root_grants_read_only_after_adding() {
        let before = Policy::new(HOME, &[]);
        assert!(!before.can_read("D:\\data\\skills\\foo\\SKILL.md"));
        let after = Policy::new(HOME, &["D:\\data\\skills".to_string()]);
        assert!(after.can_read("D:\\data\\skills\\foo\\SKILL.md"));
    }

    #[test]
    fn wsl_agent_dirs_are_readable_for_home_and_root_users() {
        let policy = Policy::new(HOME, &[]);
        assert!(policy.can_read("\\\\wsl$\\Ubuntu\\home\\dev\\.claude\\skills\\a\\SKILL.md"));
        assert!(policy.can_read("\\\\wsl.localhost\\Ubuntu\\root\\.cursor\\skills"));
    }

    #[test]
    fn wsl_system_and_secret_paths_are_rejected() {
        let policy = Policy::new(HOME, &[]);
        assert!(!policy.can_read("\\\\wsl$\\Ubuntu\\etc\\passwd"));
        assert!(!policy.can_read("\\\\wsl$\\Ubuntu\\home\\dev\\.ssh\\id_rsa"));
        assert!(!policy.can_read("\\\\wsl$\\Ubuntu\\home\\dev\\.config\\x"));
    }

    #[test]
    fn write_allows_only_skill_md_outside_manage_dir() {
        let policy = Policy::new(HOME, &[]);
        assert!(policy.can_write("C:\\Users\\dev\\.claude\\skills\\demo\\SKILL.md"));
        assert!(policy.can_write("C:\\Users\\dev\\.claude\\skills\\demo\\skill.md"));
        assert!(!policy.can_write("C:\\Users\\dev\\.claude\\settings.json"));
        assert!(!policy.can_write("C:\\Users\\dev\\.cursor\\skills\\demo\\scripts\\run.ps1"));
    }

    #[test]
    fn write_allows_only_whitelisted_files_under_manage_dir() {
        let policy = Policy::new(HOME, &[]);
        assert!(policy.can_write("C:\\Users\\dev\\.manage-skills\\index.json"));
        assert!(policy.can_write("C:\\Users\\dev\\.manage-skills\\history.jsonl"));
        assert!(policy.can_write("C:\\Users\\dev\\.manage-skills\\blobs\\0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef.md"));
        assert!(policy.can_write("C:\\Users\\dev\\.manage-skills\\backups\\.lock"));
        assert!(policy.can_write("C:\\Users\\dev\\.manage-skills\\backups\\2026-12-24T17-25-00-123Z\\0-claude-skill-SKILL.md"));
        assert!(policy.can_write("C:\\Users\\dev\\.manage-skills\\backups\\2026-12-24T17-25-00-123Z\\pre-restore\\2026-12-24_17-25-00\\0-skill-SKILL.md"));
        assert!(policy.can_write("C:\\Users\\dev\\.manage-skills\\reports\\hub-diff-2026-12-24T17-25-00-123Z.md"));
        assert!(policy.can_write("C:\\Users\\dev\\.manage-skills\\vectors\\local-model-384.jsonl"));

        assert!(!policy.can_write("C:\\Users\\dev\\.manage-skills\\desktop-settings.json"));
        assert!(!policy.can_write("C:\\Users\\dev\\.manage-skills\\target\\repo\\SKILL.md"));
        assert!(!policy.can_write("C:\\Users\\dev\\.manage-skills\\.git\\config"));
        assert!(!policy.can_write("C:\\Users\\dev\\.manage-skills\\cache\\x.json"));
        assert!(!policy.can_write("C:\\Users\\dev\\.manage-skills\\plans\\plan-1.json"));
        assert!(!policy.can_write("C:\\Users\\dev\\.manage-skills\\unknown.json"));
        assert!(!policy.can_write("C:\\Users\\dev\\.manage-skills\\backups\\promote-123\\x"));
        assert!(!policy.can_write("C:\\Users\\dev\\.manage-skills\\backups\\2026-12-24T17-25-00-123Z\\..\\escape.json"));
        assert!(!policy.can_write("C:\\Users\\dev\\.manage-skills\\backups\\2026-12-24T17-25-00-123Z\\x\\SKILL.md"));
        assert!(!policy.can_write("C:\\Users\\dev\\.manage-skills\\reports\\other.md"));
        assert!(!policy.can_write("C:\\Users\\dev\\.manage-skills\\vectors\\..\\desktop-settings.json"));
        assert!(!policy.can_write("C:\\Users\\dev\\.manage-skills\\blobs\\bad.md"));

        assert!(policy.can_create_dir("C:\\Users\\dev\\.manage-skills"));
        assert!(policy.can_create_dir("C:\\Users\\dev\\.manage-skills\\backups"));
        assert!(policy.can_create_dir("C:\\Users\\dev\\.manage-skills\\backups\\2026-12-24T17-25-00-123Z"));
        assert!(policy.can_create_dir("C:\\Users\\dev\\.manage-skills\\backups\\2026-12-24T17-25-00-123Z\\pre-restore"));
        assert!(policy.can_create_dir("C:\\Users\\dev\\.manage-skills\\backups\\2026-12-24T17-25-00-123Z\\pre-restore\\2026-12-24_17-25-00"));
        assert!(policy.can_create_dir("C:\\Users\\dev\\.manage-skills\\reports"));
        assert!(policy.can_create_dir("C:\\Users\\dev\\.manage-skills\\vectors"));
        assert!(policy.can_create_dir("C:\\Users\\dev\\.manage-skills\\blobs"));
        assert!(!policy.can_create_dir("C:\\Users\\dev\\.manage-skills\\cache\\sources\\x"));
        assert!(!policy.can_create_dir("C:\\Users\\dev\\.manage-skills\\target\\x"));
        assert!(!policy.can_create_dir("C:\\Users\\dev\\.manage-skills\\backups\\promote-1"));
        assert!(!policy.can_create_dir("C:\\Users\\dev\\.manage-skills\\plans"));

        assert!(policy.can_remove_dir("C:\\Users\\dev\\.manage-skills\\backups\\2026-12-24T17-25-00-123Z"));
        assert!(!policy.can_remove_dir("C:\\Users\\dev\\.manage-skills\\backups"));
        assert!(!policy.can_remove_dir("C:\\Users\\dev\\.manage-skills\\backups\\promote-1"));
        assert!(!policy.can_remove_dir("C:\\Users\\dev\\.manage-skills\\reports"));

        assert!(policy.can_exclusive_lock("C:\\Users\\dev\\.manage-skills\\backups\\.lock"));
        assert!(!policy.can_exclusive_lock("C:\\Users\\dev\\.manage-skills\\index.json"));

        assert!(policy.can_write_dir("C:\\Users\\dev\\.manage-skills\\backups\\2026"));
        assert!(!policy.can_write_dir("C:\\Users\\dev\\.claude\\skills"));
    }

    #[test]
    fn read_files_alias_tracks_parent_not_file_symlink() {
        let canon = |p: &str| {
            if p.eq_ignore_ascii_case("C:\\Users\\dev") {
                Some("D:\\real-home".to_string())
            } else if p.eq_ignore_ascii_case("C:\\Users\\dev\\.claude.json") {
                Some("E:\\secret\\outside.json".to_string())
            } else {
                None
            }
        };
        let aliased = Policy::new(HOME, &[]).with_aliases(&canon);
        // 主目录本身是链接时，真实位置下的 .claude.json 仍可读
        assert!(aliased.can_read("D:\\real-home\\.claude.json"));
        // .claude.json 自身是指向外部文件的链接时，外部目标不在白名单中
        assert!(!aliased.can_read("E:\\secret\\outside.json"));
    }

    #[test]
    fn source_cache_is_read_only_but_clone_dirs_are_allowed() {
        let policy = Policy::new(HOME, &[]);
        let source = "C:\\Users\\dev\\.manage-skills\\cache\\sources\\src-a\\demo\\SKILL.md";
        assert!(policy.can_read(source));
        assert!(!policy.can_write(source));
        assert!(!policy.can_write("C:\\Users\\dev\\.manage-skills\\cache\\sources\\src-a\\scripts\\run.sh"));
        assert!(!policy.can_write("C:\\Users\\dev\\.manage-skills\\cache\\sources"));
        // clone/pull 的目录创建走 authorize_source_cache（can_write_dir），仍被允许
        assert!(policy.can_write_dir("C:\\Users\\dev\\.manage-skills\\cache\\sources\\src-a"));
        assert!(policy.can_write("C:\\Users\\dev\\.manage-skills\\backups\\2026-12-24\\0-src-SKILL.md"));

        let canon = |p: &str| {
            if p.eq_ignore_ascii_case("C:\\Users\\dev\\.manage-skills") {
                Some("D:\\real\\.manage-skills".to_string())
            } else {
                None
            }
        };
        let aliased = policy.with_aliases(&canon);
        assert!(!aliased.can_write("D:\\real\\.manage-skills\\cache\\sources\\src-a\\SKILL.md"));
        assert!(aliased.can_write("D:\\real\\.manage-skills\\index.json"));
    }

    #[test]
    fn write_rejects_wsl_non_skill_files() {
        let policy = Policy::new(HOME, &[]);
        assert!(!policy.can_write("\\\\wsl$\\Ubuntu\\home\\dev\\.claude\\settings.json"));
        assert!(policy.can_write("\\\\wsl$\\Ubuntu\\home\\dev\\.claude\\skills\\a\\SKILL.md"));
    }

    #[test]
    fn split_parent_separates_name_and_directory() {
        assert_eq!(
            split_parent("C:\\Users\\dev\\SKILL.md"),
            Some(("C:\\Users\\dev".to_string(), "SKILL.md".to_string()))
        );
        assert_eq!(split_parent("C:\\SKILL.md"), Some(("C:\\".to_string(), "SKILL.md".to_string())));
        assert_eq!(split_parent("SKILL.md"), None);
    }

    #[test]
    fn resolve_path_without_links_is_normalized_input() {
        assert_eq!(
            resolve_path("C:\\Users\\dev\\.claude\\skills\\new\\SKILL.md", &no_links),
            "C:\\Users\\dev\\.claude\\skills\\new\\SKILL.md"
        );
    }

    #[test]
    fn symlinked_agent_root_is_resolved_and_allowed_via_alias() {
        // 模拟：~/.claude 实为 D:\dotfiles\.claude
        let canon = |p: &str| {
            if p.eq_ignore_ascii_case("C:\\Users\\dev\\.claude") {
                Some("D:\\dotfiles\\.claude".to_string())
            } else {
                None
            }
        };
        let literal = Policy::new(HOME, &[]);
        let aliased = literal.with_aliases(&canon);
        let target = "C:\\Users\\dev\\.claude\\skills\\demo\\SKILL.md";

        let resolved = resolve_path(target, &canon);
        assert_eq!(resolved, "D:\\dotfiles\\.claude\\skills\\demo\\SKILL.md");
        assert!(aliased.can_write(&resolved));
    }

    #[test]
    fn short_temp_home_aliases_resolved_manage_dir_before_it_exists() {
        // 模拟 GitHub Windows runner：HOME 为 8.3 短路径，canonicalize 只认已存在的祖先，
        // `.manage-skills` 尚未创建，但解析目标路径时已按长路径拼出尾部。
        let short_home = "C:\\Users\\RUNNER~1\\AppData\\Local\\Temp\\msk-copy-ok";
        let long_home = "C:\\Users\\runneradmin\\AppData\\Local\\Temp\\msk-copy-ok";
        let canon = |p: &str| {
            if p.eq_ignore_ascii_case(short_home) {
                Some(long_home.to_string())
            } else {
                None
            }
        };
        let policy = Policy::new(short_home, &[]).with_aliases(&canon);
        let short_target = format!("{short_home}\\.manage-skills\\target\\hub\\kept\\demo");
        let resolved = resolve_path(&short_target, &canon);
        assert_eq!(
            resolved,
            format!("{long_home}\\.manage-skills\\target\\hub\\kept\\demo")
        );
        assert!(policy.can_write_dir(&short_target));
        assert!(policy.can_write_dir(&resolved));
        assert!(policy.can_read(&resolve_path(
            &format!("{short_home}\\.claude\\skills\\demo\\SKILL.md"),
            &canon
        )));
    }

    #[test]
    fn symlink_escape_outside_authorized_roots_is_rejected() {
        // 模拟：~/.claude\skills 是指向 E:\evil 的链接，写入会越界
        let canon = |p: &str| {
            if p.eq_ignore_ascii_case("C:\\Users\\dev\\.claude\\skills") {
                Some("E:\\evil".to_string())
            } else {
                None
            }
        };
        let aliased = Policy::new(HOME, &[]).with_aliases(&canon);
        let target = "C:\\Users\\dev\\.claude\\skills\\demo\\SKILL.md";
        let resolved = resolve_path(target, &canon);
        assert_eq!(resolved, "E:\\evil\\demo\\SKILL.md");
        assert!(!aliased.can_write(&resolved));
    }

    #[test]
    fn manage_subdir_policy_scopes_source_cache_and_target() {
        assert!(is_under_manage_subdir(
            "C:\\Users\\dev\\.manage-skills\\cache\\sources\\src-a",
            HOME,
            "cache/sources"
        ));
        assert!(is_under_manage_subdir(
            "C:\\Users\\dev\\.manage-skills\\target\\hub\\kept\\alpha",
            HOME,
            "target"
        ));
        assert!(!is_under_manage_subdir(
            "C:\\Users\\dev\\.manage-skills\\index.json",
            HOME,
            "cache/sources"
        ));
        assert!(!is_under_manage_subdir(
            "C:\\Users\\dev\\.claude\\skills\\alpha",
            HOME,
            "target"
        ));
    }

    #[test]
    fn unique_resolution_keeps_missing_tail_components() {
        let canon = |p: &str| {
            if p.eq_ignore_ascii_case("C:\\Users\\dev\\.cursor") {
                Some("C:\\Users\\dev\\.cursor".to_string())
            } else {
                None
            }
        };
        assert_eq!(
            resolve_path("C:\\Users\\dev\\.cursor\\not\\yet\\there\\SKILL.md", &canon),
            "C:\\Users\\dev\\.cursor\\not\\yet\\there\\SKILL.md"
        );
    }

    #[test]
    fn merge_roots_unions_and_dedupes_case_insensitively() {
        let merged = merge_roots(&[
            vec!["C:\\Users\\dev\\.agents\\skills".to_string()],
            vec![
                "c:\\users\\dev\\.AGENTS\\skills".to_string(),
                "D:\\data\\skills".to_string(),
            ],
        ]);
        assert_eq!(
            merged,
            vec![
                "C:\\Users\\dev\\.agents\\skills".to_string(),
                "D:\\data\\skills".to_string()
            ]
        );
    }

    #[test]
    fn remove_root_is_case_insensitive_and_reports_hit() {
        let mut roots = vec![
            "C:\\Users\\dev\\.agents\\skills".to_string(),
            "D:\\data\\skills".to_string(),
        ];
        assert!(remove_root(&mut roots, "c:\\users\\dev\\.agents\\skills"));
        assert_eq!(roots, vec!["D:\\data\\skills".to_string()]);
        assert!(!remove_root(&mut roots, "C:\\Users\\dev\\.agents\\skills"));
    }

    #[test]
    fn parent_is_under_requires_target_below_clone_root() {
        let manage = "C:\\Users\\dev\\.manage-skills";
        assert!(parent_is_under(
            "C:\\Users\\dev\\.manage-skills\\target\\hub\\kept\\alpha",
            manage
        ));
        assert!(parent_is_under("C:\\Users\\dev\\.manage-skills\\other", manage));
        assert!(parent_is_under(
            "c:\\users\\dev\\.MANAGE-SKILLS\\target\\a",
            "C:\\Users\\dev\\.manage-skills"
        ));
        // 目标等于允许根时父目录落在根外，必须拒绝
        assert!(!parent_is_under("C:\\Users\\dev\\.manage-skills", manage));
        assert!(!parent_is_under("C:\\Users\\dev\\.tmp-1", manage));
        assert!(!parent_is_under(
            "C:\\Users\\dev\\.manage-skills-evil\\target\\a",
            manage
        ));
        assert!(!parent_is_under("C:\\Users\\dev", manage));
        assert!(!parent_is_under("C:\\", manage));
    }

    #[test]
    fn paths_overlap_rejects_equal_and_nested_paths() {
        let from = "C:\\Users\\dev\\.manage-skills\\source\\demo";
        assert!(paths_overlap(from, from));
        assert!(paths_overlap("C:\\Users\\dev\\.manage-skills\\source\\demo\\sub", from));
        assert!(paths_overlap(from, "C:\\Users\\dev\\.manage-skills\\source"));
        assert!(paths_overlap(
            "c:\\users\\dev\\.manage-skills\\SOURCE\\DEMO",
            "C:\\Users\\dev\\.manage-skills\\source\\demo\\deep\\x"
        ));
        assert!(!paths_overlap(
            from,
            "C:\\Users\\dev\\.manage-skills\\target\\hub\\kept\\demo"
        ));
        assert!(!paths_overlap(from, "C:\\Users\\dev\\.manage-skills\\source\\demo-evil"));
    }
}
