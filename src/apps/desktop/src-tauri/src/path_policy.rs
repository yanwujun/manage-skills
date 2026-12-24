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

    /// 文件写/删授权：`~/.manage-skills` 内任意文件，或读授权范围内名为 `SKILL.md` 的文件；
    /// `cache/sources` 等只读目录永远拒绝写入/删除。
    pub fn can_write(&self, path: &str) -> bool {
        let normalized = normalize_str(path);
        if self.read_only_dirs.iter().any(|dir| is_under(&normalized, dir)) {
            return false;
        }
        self.can_write_dir(&normalized)
            || (self.can_read(&normalized) && eq_ci(file_name(&normalized), SKILL_FILE))
    }

    /// 把每个授权根（及 `~/.manage-skills`）的真实路径也纳入授权集合。
    /// 用于符号链接/联接解析后的二次校验：根本身是链接时，真实位置同样视为授权。
    pub fn with_aliases(&self, canonicalize: &dyn Fn(&str) -> Option<String>) -> Policy {
        let mut roots = self.roots.clone();
        let mut manage_dirs = self.manage_dirs.clone();
        for root in &self.roots {
            if let Some(real) = canonicalize(root) {
                let real = normalize_str(&real);
                if self.manage_dirs.iter().any(|dir| eq_ci(dir, root)) {
                    push_unique(&mut manage_dirs, real.clone());
                }
                push_unique(&mut roots, real);
            }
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
        Policy {
            roots,
            manage_dirs,
            read_files: self.read_files.clone(),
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
    fn write_allows_any_file_under_manage_dir() {
        let policy = Policy::new(HOME, &[]);
        assert!(policy.can_write("C:\\Users\\dev\\.manage-skills\\index.json"));
        assert!(policy.can_write_dir("C:\\Users\\dev\\.manage-skills\\backups\\2026"));
        assert!(!policy.can_write_dir("C:\\Users\\dev\\.claude\\skills"));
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
        assert!(policy.can_write("C:\\Users\\dev\\.manage-skills\\backups\\2026-12-24\\x\\SKILL.md"));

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
}
