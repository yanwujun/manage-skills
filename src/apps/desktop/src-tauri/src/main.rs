#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod path_policy;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::UNIX_EPOCH;

use path_policy::{join, normalize_str, resolve_path, split_parent, Policy, MANAGE_DIR};
use serde::{Deserialize, Serialize};
use tauri::State;

static TMP_SEQ: AtomicU64 = AtomicU64::new(0);

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct FsEntry {
    name: String,
    is_file: bool,
    is_directory: bool,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct FileStat {
    size: u64,
    mtime_ms: u64,
    is_file: bool,
    is_directory: bool,
    is_symlink: bool,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct WslDistro {
    name: String,
    reachable: bool,
}

/// `~/.manage-skills/desktop-settings.json`：仅保存用户通过「添加扫描根」授权的目录。
#[derive(Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct DesktopSettings {
    #[serde(default)]
    allowed_roots: Vec<String>,
}

struct AppState {
    home: PathBuf,
    user_roots: Mutex<Vec<String>>,
    settings_path: PathBuf,
}

fn home_dir() -> PathBuf {
    std::env::var("MANAGE_SKILLS_HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("."))
}

/// 真实路径（Windows 下会带 `\\?\` 前缀，策略层统一剥离）。
fn canonical_string(path: &str) -> Option<String> {
    fs::canonicalize(path)
        .ok()
        .map(|real| real.to_string_lossy().into_owned())
}

impl AppState {
    /// 当前授权策略：默认 Agent 目录 + 用户扫描根，并纳入符号链接/联接解析后的真实位置。
    fn policy(&self) -> Policy {
        let roots = self.user_roots.lock().unwrap().clone();
        let home = self.home.to_string_lossy().to_string();
        Policy::new(&home, &roots).with_aliases(&canonical_string)
    }
}

fn unauthorized(path: &str) -> String {
    format!("路径未授权：{path}")
}

fn is_symlink(path: &str) -> bool {
    fs::symlink_metadata(path)
        .map(|meta| meta.file_type().is_symlink())
        .unwrap_or(false)
}

fn authorize_read(state: &AppState, path: &str) -> Result<(), String> {
    if state.policy().can_read(path) {
        Ok(())
    } else {
        Err(unauthorized(path))
    }
}

/// 写入：文件必须可写（manage 目录内任意文件，或授权范围内的 SKILL.md），
/// 目标本身不得是符号链接，且解析父目录链接后的真实位置仍须可写。
fn authorize_write(state: &AppState, path: &str) -> Result<(), String> {
    let policy = state.policy();
    let normalized = normalize_str(path);
    if !policy.can_write(&normalized) {
        return Err(unauthorized(path));
    }
    if is_symlink(path) {
        return Err(format!("拒绝写入符号链接，请直接操作其指向的真实文件：{path}"));
    }
    let resolved = resolve_path(&normalized, &canonical_string);
    if !policy.can_write(&resolved) {
        return Err(format!("写入目标经链接指向授权范围之外，已拒绝：{path}"));
    }
    Ok(())
}

/// 创建目录：仅允许 `~/.manage-skills` 内（备份、索引、配置目录）。
fn authorize_create_dir(state: &AppState, path: &str) -> Result<(), String> {
    let policy = state.policy();
    let normalized = normalize_str(path);
    if !policy.can_write_dir(&normalized) {
        return Err(unauthorized(path));
    }
    let resolved = resolve_path(&normalized, &canonical_string);
    if !policy.can_write_dir(&resolved) {
        return Err(format!("目录经链接指向授权范围之外，已拒绝：{path}"));
    }
    Ok(())
}

/// 删除：只解析父目录。若目标本身是符号链接，删除的是链接而不是其指向的文件。
fn authorize_remove(state: &AppState, path: &str) -> Result<(), String> {
    let policy = state.policy();
    let normalized = normalize_str(path);
    if !policy.can_write(&normalized) {
        return Err(unauthorized(path));
    }
    let (parent, name) = split_parent(&normalized).ok_or_else(|| unauthorized(path))?;
    let resolved = join(&resolve_path(&parent, &canonical_string), &name);
    if !policy.can_write(&resolved) {
        return Err(format!("删除目标经链接指向授权范围之外，已拒绝：{path}"));
    }
    Ok(())
}

fn tmp_path_for(target: &Path) -> PathBuf {
    let seq = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let name = target
        .file_name()
        .map(|item| item.to_string_lossy().into_owned())
        .unwrap_or_else(|| "file".to_string());
    target.with_file_name(format!(".{name}.{}-{seq}.tmp", std::process::id()))
}

/// 原子写：唯一临时文件 + rename。失败时清理临时文件，旧文件保持不变。
fn atomic_write(target: &Path, content: &str) -> Result<(), String> {
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    let tmp = tmp_path_for(target);
    fs::write(&tmp, content).map_err(|error| error.to_string())?;
    if let Err(error) = fs::rename(&tmp, target) {
        let _ = fs::remove_file(&tmp);
        return Err(error.to_string());
    }
    Ok(())
}

fn persist_user_roots(state: &AppState, roots: &[String]) -> Result<(), String> {
    let settings = DesktopSettings {
        allowed_roots: roots.to_vec(),
    };
    let content = serde_json::to_string_pretty(&settings).map_err(|error| error.to_string())?;
    atomic_write(&state.settings_path, &format!("{content}\n"))
}

/// 修改用户扫描根：先内存修改，持久化失败则回滚，保证内存与磁盘一致。
fn update_user_roots<F>(state: &AppState, mutate: F) -> Result<(), String>
where
    F: FnOnce(&mut Vec<String>) -> Result<(), String>,
{
    let mut guard = state.user_roots.lock().unwrap();
    let roots: &mut Vec<String> = &mut guard;
    let previous = roots.clone();
    mutate(&mut *roots)?;
    if let Err(error) = persist_user_roots(state, roots.as_slice()) {
        *roots = previous;
        return Err(error);
    }
    Ok(())
}

fn load_user_roots(settings_path: &Path) -> Vec<String> {
    let Ok(raw) = fs::read_to_string(settings_path) else {
        return Vec::new();
    };
    match serde_json::from_str::<DesktopSettings>(&raw) {
        Ok(settings) => {
            let mut roots: Vec<String> = Vec::new();
            for root in settings.allowed_roots {
                let normalized = normalize_str(&root);
                if !normalized.is_empty()
                    && !roots.iter().any(|item| item.eq_ignore_ascii_case(&normalized))
                {
                    roots.push(normalized);
                }
            }
            roots
        }
        Err(error) => {
            // 配置损坏：备份原文件后以空白名单启动，避免静默覆盖用户内容
            eprintln!("desktop-settings.json 解析失败，已备份并重置：{error}");
            let _ = fs::rename(settings_path, settings_path.with_extension("json.bak"));
            Vec::new()
        }
    }
}

#[tauri::command]
fn app_paths(state: State<AppState>) -> serde_json::Value {
    let home = &state.home;
    let manage = home.join(MANAGE_DIR);
    serde_json::json!({
        "home": home.to_string_lossy(),
        "manageSkillsDir": manage.to_string_lossy(),
        "index": manage.join("index.json").to_string_lossy(),
        "similarity": manage.join("similarity.json").to_string_lossy(),
        "history": manage.join("history.jsonl").to_string_lossy(),
        "config": manage.join("config.json").to_string_lossy(),
        "desktopSettings": state.settings_path.to_string_lossy(),
        "version": env!("CARGO_PKG_VERSION"),
    })
}

#[tauri::command]
fn allow_root(path: String, state: State<AppState>) -> Result<(), String> {
    if !Path::new(&path).is_dir() {
        return Err(format!("目录不存在或不是文件夹：{path}"));
    }
    let real = canonical_string(&path).unwrap_or_else(|| path.clone());
    let normalized = normalize_str(&real);
    update_user_roots(&state, |roots| {
        if !roots.iter().any(|item| item.eq_ignore_ascii_case(&normalized)) {
            roots.push(normalized.clone());
        }
        Ok(())
    })
}

#[tauri::command]
fn list_allowed_roots(state: State<AppState>) -> Vec<String> {
    state.user_roots.lock().unwrap().clone()
}

/// 仅允许移除用户添加的扫描根；默认 Agent 目录不可移除。
#[tauri::command]
fn remove_root(path: String, state: State<AppState>) -> Result<(), String> {
    let target = normalize_str(&path);
    update_user_roots(&state, |roots| {
        let before = roots.len();
        roots.retain(|item| !item.eq_ignore_ascii_case(&target));
        if roots.len() == before {
            return Err(format!("仅可移除用户添加的扫描根：{path}"));
        }
        Ok(())
    })
}

#[tauri::command]
fn read_dir(path: String, state: State<AppState>) -> Result<Vec<FsEntry>, String> {
    authorize_read(&state, &path)?;
    let entries = fs::read_dir(&path).map_err(|error| error.to_string())?;
    let mut result = Vec::new();
    for entry in entries.flatten() {
        let file_type = match entry.file_type() {
            Ok(value) => value,
            Err(_) => continue,
        };
        result.push(FsEntry {
            name: entry.file_name().to_string_lossy().to_string(),
            is_file: file_type.is_file(),
            is_directory: file_type.is_dir(),
        });
    }
    result.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(result)
}

#[tauri::command]
fn read_text_file(path: String, state: State<AppState>) -> Result<String, String> {
    authorize_read(&state, &path)?;
    fs::read_to_string(&path).map_err(|error| error.to_string())
}

#[tauri::command]
fn stat(path: String, state: State<AppState>) -> Result<Option<FileStat>, String> {
    authorize_read(&state, &path)?;
    match fs::symlink_metadata(&path) {
        Ok(meta) => Ok(Some(FileStat {
            size: meta.len(),
            mtime_ms: meta
                .modified()
                .ok()
                .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
                .map(|duration| duration.as_millis() as u64)
                .unwrap_or(0),
            is_file: meta.file_type().is_file(),
            is_directory: meta.file_type().is_dir(),
            is_symlink: meta.file_type().is_symlink(),
        })),
        Err(_) => Ok(None),
    }
}

#[tauri::command]
fn list_wsl_distros() -> Vec<WslDistro> {
    let mut result = Vec::new();
    if let Ok(entries) = fs::read_dir("\\\\wsl$") {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            let reachable = entry.path().is_dir();
            result.push(WslDistro { name, reachable });
        }
    }
    result.sort_by(|a, b| a.name.cmp(&b.name));
    result
}

#[tauri::command]
fn write_text_file_atomic(
    path: String,
    content: String,
    state: State<AppState>,
) -> Result<(), String> {
    authorize_write(&state, &path)?;
    atomic_write(Path::new(&path), &content)
}

#[tauri::command]
fn create_dir(path: String, state: State<AppState>) -> Result<(), String> {
    authorize_create_dir(&state, &path)?;
    fs::create_dir_all(&path).map_err(|error| error.to_string())
}

#[tauri::command]
fn copy_file(from: String, to: String, state: State<AppState>) -> Result<(), String> {
    authorize_read(&state, &from)?;
    authorize_write(&state, &to)?;
    if let Some(parent) = Path::new(&to).parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    fs::copy(&from, &to)
        .map(|_| ())
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn remove_file(path: String, state: State<AppState>) -> Result<(), String> {
    authorize_remove(&state, &path)?;
    match fs::remove_file(&path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

fn main() {
    let home = home_dir();
    let settings_path = home.join(MANAGE_DIR).join("desktop-settings.json");
    let user_roots = load_user_roots(&settings_path);
    let state = AppState {
        home,
        user_roots: Mutex::new(user_roots),
        settings_path,
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(state)
        .invoke_handler(tauri::generate_handler![
            app_paths,
            allow_root,
            list_allowed_roots,
            remove_root,
            read_dir,
            read_text_file,
            stat,
            list_wsl_distros,
            write_text_file_atomic,
            create_dir,
            copy_file,
            remove_file
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
