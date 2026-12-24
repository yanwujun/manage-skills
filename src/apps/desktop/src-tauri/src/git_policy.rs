//! git 地址与 revision 输入校验（纯函数，不依赖 tauri）。
//!
//! 桌面端仅允许 https/http/ssh/git 协议与 `git@host:path` 形式，拒绝 `file://`、
//! 选项注入与未知协议；rev 仅允许安全字符集。注释与 `path_policy.rs` 保持一致，
//! 可在 Linux 容器内用 `rustc --test` 独立运行（见根目录 `npm run test:rust`）。

fn is_valid_scp(value: &str) -> bool {
    let Some((host, path)) = value.split_once(':') else {
        return false;
    };
    if host.is_empty() || host.starts_with('-') || path.is_empty() {
        return false;
    }
    if host.contains('/') {
        return false;
    }
    if !host
        .chars()
        .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '.' | '-' | '_'))
    {
        return false;
    }
    !path.starts_with('-')
}

/// 校验桌面端允许执行的 git URL（拒绝 file://）。
pub fn is_allowed_git_url(value: &str) -> bool {
    if value.is_empty() || value.len() > 2048 || value.starts_with('-') {
        return false;
    }
    if value
        .chars()
        .any(|ch| ch.is_whitespace() || ch.is_control() || ch == '\\')
    {
        return false;
    }
    if let Some(rest) = value.strip_prefix("git@") {
        return is_valid_scp(rest);
    }
    let Some((scheme, rest)) = value.split_once("://") else {
        return false;
    };
    let scheme = scheme.to_ascii_lowercase();
    if !matches!(scheme.as_str(), "https" | "http" | "ssh" | "git") {
        return false;
    }
    if rest.is_empty() || rest.starts_with('/') || rest.starts_with('-') {
        return false;
    }
    let Some((authority, path)) = rest.split_once('/') else {
        return false;
    };
    if authority.is_empty() || path.is_empty() {
        return false;
    }
    let host_part = authority.rsplit('@').next().unwrap_or("");
    let host = host_part.split(':').next().unwrap_or("");
    if host.is_empty() || host.starts_with('-') {
        return false;
    }
    true
}

/// 校验传给 git 的 revision：非空、不超过 128、不以 `-` 开头、仅安全字符。
pub fn is_safe_rev(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 128
        && !value.starts_with('-')
        && value
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '.' | '^' | '~' | '/'))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_allowed_git_urls() {
        assert!(is_allowed_git_url("https://github.com/a/b.git"));
        assert!(is_allowed_git_url("http://host/repo"));
        assert!(is_allowed_git_url("ssh://git@host:22/a"));
        assert!(is_allowed_git_url("git://host/a"));
        assert!(is_allowed_git_url("git@github.com:a/b.git"));
    }

    #[test]
    fn rejects_dangerous_git_urls() {
        assert!(!is_allowed_git_url("file:///C:/secret-repo"));
        assert!(!is_allowed_git_url("ext::sh -c id"));
        assert!(!is_allowed_git_url("foo://host/x"));
        assert!(!is_allowed_git_url("-c"));
        assert!(!is_allowed_git_url("--upload-pack=evil"));
        assert!(!is_allowed_git_url(""));
        assert!(!is_allowed_git_url("https://"));
        assert!(!is_allowed_git_url("https:///path"));
        assert!(!is_allowed_git_url("https://host/a b"));
        assert!(!is_allowed_git_url("git@"));
        assert!(!is_allowed_git_url("git@host"));
        assert!(!is_allowed_git_url("git@-oProxyCommand=id:repo"));
        assert!(!is_allowed_git_url("https://-evil.example/repo"));
        assert!(!is_allowed_git_url("https://host\\repo"));
    }

    #[test]
    fn accepts_safe_revisions() {
        assert!(is_safe_rev("HEAD"));
        assert!(is_safe_rev("HEAD~1"));
        assert!(is_safe_rev("origin/main"));
        assert!(is_safe_rev("0123456789abcdef0123456789abcdef01234567"));
        assert!(is_safe_rev("v1.0.0^"));
    }

    #[test]
    fn rejects_unsafe_revisions() {
        assert!(!is_safe_rev("--output=/tmp/x"));
        assert!(!is_safe_rev("-p"));
        assert!(!is_safe_rev(""));
        assert!(!is_safe_rev(&"a".repeat(129)));
        assert!(!is_safe_rev("HEAD main"));
        assert!(!is_safe_rev("HEAD;rm"));
        assert!(!is_safe_rev("HEAD\n"));
    }
}
