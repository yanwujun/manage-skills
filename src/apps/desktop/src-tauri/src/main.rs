#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod git_policy;
mod path_policy;

use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::UNIX_EPOCH;

use path_policy::{
    is_under_manage_subdir, join, merge_roots, normalize_str, remove_root as remove_root_from,
    resolve_path, split_parent, Policy, MANAGE_DIR,
};
use serde::{Deserialize, Serialize};
use tauri::State;

static TMP_SEQ: AtomicU64 = AtomicU64::new(0);

/// Windows 凭据管理器（Advapi32 CredWrite/CredRead/CredDelete），避免新增 crate 依赖。
#[cfg(windows)]
mod cred {
    use std::ffi::c_void;
    use std::ptr::null_mut;

    const CRED_TYPE_GENERIC: u32 = 1;
    const CRED_PERSIST_LOCAL_MACHINE: u32 = 2;
    const ERROR_NOT_FOUND: i32 = 1168;

    #[repr(C)]
    struct FileTime {
        low: u32,
        high: u32,
    }

    #[repr(C)]
    struct CredentialW {
        flags: u32,
        type_: u32,
        target_name: *mut u16,
        comment: *mut u16,
        last_written: FileTime,
        credential_blob_size: u32,
        credential_blob: *mut u8,
        persist: u32,
        attribute_count: u32,
        attributes: *mut c_void,
        target_alias: *mut u16,
        user_name: *mut u16,
    }

    #[link(name = "Advapi32")]
    extern "system" {
        fn CredWriteW(credential: *const CredentialW, flags: u32) -> i32;
        fn CredReadW(
            target_name: *const u16,
            type_: u32,
            flags: u32,
            credential: *mut *mut CredentialW,
        ) -> i32;
        fn CredDeleteW(target_name: *const u16, type_: u32, flags: u32) -> i32;
        fn CredFree(buffer: *mut c_void);
    }

    fn wide(value: &str) -> Vec<u16> {
        value.encode_utf16().chain(Some(0)).collect()
    }

    pub fn set(target: &str, user: &str, secret: &str) -> Result<(), String> {
        let mut target = wide(target);
        let mut user = wide(user);
        let mut blob = secret.as_bytes().to_vec();
        let credential = CredentialW {
            flags: 0,
            type_: CRED_TYPE_GENERIC,
            target_name: target.as_mut_ptr(),
            comment: null_mut(),
            last_written: FileTime { low: 0, high: 0 },
            credential_blob_size: blob.len() as u32,
            credential_blob: blob.as_mut_ptr(),
            persist: CRED_PERSIST_LOCAL_MACHINE,
            attribute_count: 0,
            attributes: null_mut(),
            target_alias: null_mut(),
            user_name: user.as_mut_ptr(),
        };
        let ok = unsafe { CredWriteW(&credential, 0) };
        if ok == 0 {
            return Err(format!(
                "写入 Windows 凭据失败：{}",
                std::io::Error::last_os_error()
            ));
        }
        Ok(())
    }

    pub fn get(target: &str) -> Result<Option<String>, String> {
        let target = wide(target);
        let mut pointer: *mut CredentialW = null_mut();
        let ok = unsafe { CredReadW(target.as_ptr(), CRED_TYPE_GENERIC, 0, &mut pointer) };
        if ok == 0 {
            let error = std::io::Error::last_os_error();
            if error.raw_os_error() == Some(ERROR_NOT_FOUND) {
                return Ok(None);
            }
            return Err(format!("读取 Windows 凭据失败：{error}"));
        }
        let credential = unsafe { &*pointer };
        let bytes = unsafe {
            std::slice::from_raw_parts(
                credential.credential_blob,
                credential.credential_blob_size as usize,
            )
        };
        let secret = String::from_utf8_lossy(bytes).into_owned();
        unsafe { CredFree(pointer as *mut c_void) };
        Ok(Some(secret))
    }

    pub fn clear(target: &str) -> Result<(), String> {
        let target = wide(target);
        let ok = unsafe { CredDeleteW(target.as_ptr(), CRED_TYPE_GENERIC, 0) };
        if ok == 0 {
            let error = std::io::Error::last_os_error();
            if error.raw_os_error() == Some(ERROR_NOT_FOUND) {
                return Ok(());
            }
            return Err(format!("删除 Windows 凭据失败：{error}"));
        }
        Ok(())
    }
}

#[cfg(not(windows))]
mod cred {
    pub fn set(_target: &str, _user: &str, _secret: &str) -> Result<(), String> {
        Err("当前平台不支持 Windows 凭据管理器".to_string())
    }
    pub fn get(_target: &str) -> Result<Option<String>, String> {
        Err("当前平台不支持 Windows 凭据管理器".to_string())
    }
    pub fn clear(_target: &str) -> Result<(), String> {
        Err("当前平台不支持 Windows 凭据管理器".to_string())
    }
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct FsEntry {
    name: String,
    is_file: bool,
    is_directory: bool,
    is_symbolic_link: bool,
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
    homes: Vec<String>,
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
    /// `config.json` 中 `scanRoots` 的根（CLI 与桌面端共享），与 user_roots 取并集授权。
    scan_roots: Mutex<Vec<String>>,
    settings_path: PathBuf,
    /// 用户在原生对话框中选择的译文 JSON 路径；仅本次会话有效。
    translation_grants: Mutex<Vec<String>>,
    /// 用户在原生对话框中选择的本地 hub 目录；仅本次会话有效，只读。
    hub_grants: Mutex<Vec<String>>,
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
    /// 当前授权策略：默认 Agent 目录 + 桌面授权根 + 共享配置扫描根，并纳入符号链接/联接解析后的真实位置。
    fn policy(&self) -> Policy {
        let roots = merge_roots(&[
            self.user_roots.lock().unwrap().clone(),
            self.scan_roots.lock().unwrap().clone(),
        ]);
        let home = self.home.to_string_lossy().to_string();
        Policy::new(&home, &roots).with_aliases(&canonical_string)
    }

    fn allowed_roots(&self) -> Vec<String> {
        merge_roots(&[
            self.user_roots.lock().unwrap().clone(),
            self.scan_roots.lock().unwrap().clone(),
        ])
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

fn hub_granted(state: &AppState, path: &str) -> bool {
    let normalized = normalize_str(path);
    state
        .hub_grants
        .lock()
        .unwrap()
        .iter()
        .any(|root| path_policy::is_under(&normalized, root))
}

fn authorize_read(state: &AppState, path: &str) -> Result<(), String> {
    let policy = state.policy();
    let normalized = normalize_str(path);
    if !(policy.can_read(&normalized) || hub_granted(state, &normalized)) {
        return Err(unauthorized(path));
    }
    let resolved = resolve_path(&normalized, &canonical_string);
    if policy.can_read(&resolved) || hub_granted(state, &resolved) {
        Ok(())
    } else {
        Err(format!("读取目标经链接指向授权范围之外，已拒绝：{path}"))
    }
}

/// 写入：文件必须在写白名单内（manage 已知文件/同步备份等，或授权范围内的 SKILL.md），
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

/// IPC 创建目录：仅允许 manage 内已知目录（备份/pre-restore/报告/向量/历史快照）。
fn authorize_create_dir(state: &AppState, path: &str) -> Result<(), String> {
    let policy = state.policy();
    let normalized = normalize_str(path);
    if !policy.can_create_dir(&normalized) {
        return Err(unauthorized(path));
    }
    let resolved = resolve_path(&normalized, &canonical_string);
    if !policy.can_create_dir(&resolved) {
        return Err(format!("目录经链接指向授权范围之外，已拒绝：{path}"));
    }
    Ok(())
}

/// 内部目录创建（git 源缓存、目标仓库 clone）：沿用宽目录授权，仅供受控内部命令调用。
fn authorize_internal_create_dir(state: &AppState, path: &str) -> Result<(), String> {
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

/// 删除目录：仅允许 `backups/<同步时间戳>`，拒绝符号链接与越界路径。
fn authorize_remove_dir(state: &AppState, path: &str) -> Result<(), String> {
    let policy = state.policy();
    let normalized = normalize_str(path);
    if !policy.can_remove_dir(&normalized) {
        return Err(format!("仅允许删除同步备份目录：{path}"));
    }
    if is_symlink(path) {
        return Err(format!("拒绝删除符号链接目录：{path}"));
    }
    let resolved = canonical_string(path)
        .map(|real| normalize_str(&real))
        .unwrap_or_else(|| normalized.clone());
    if !policy.can_remove_dir(&resolved) {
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

/// 原子写字节：唯一临时文件 + rename。失败时清理临时文件，旧文件保持不变。
fn atomic_write_bytes(target: &Path, content: &[u8]) -> Result<(), String> {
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

/// 原子写文本：按 UTF-8 字节写入，与非文本写入共用同一实现。
fn atomic_write(target: &Path, content: &str) -> Result<(), String> {
    atomic_write_bytes(target, content.as_bytes())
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

fn load_scan_roots(home: &Path) -> Vec<String> {
    let path = home.join(MANAGE_DIR).join("config.json");
    let Ok(raw) = fs::read_to_string(path) else {
        return Vec::new();
    };
    let Ok(config) = serde_json::from_str::<serde_json::Value>(&raw) else {
        return Vec::new();
    };
    let mut roots: Vec<String> = Vec::new();
    if let Some(items) = config.get("scanRoots").and_then(|value| value.as_array()) {
        for item in items {
            let Some(path) = item.get("path").and_then(|value| value.as_str()) else {
                continue;
            };
            let normalized = normalize_str(path);
            if !normalized.is_empty() && !roots.iter().any(|root| root.eq_ignore_ascii_case(&normalized))
            {
                roots.push(normalized);
            }
        }
    }
    roots
}

#[tauri::command]
fn reload_scan_roots(state: State<AppState>) -> Result<(), String> {
    let roots = load_scan_roots(&state.home);
    *state.scan_roots.lock().unwrap() = roots;
    Ok(())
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

fn config_json_path(home: &Path) -> PathBuf {
    home.join(MANAGE_DIR).join("config.json")
}

fn scan_roots_signature(value: Option<&serde_json::Value>) -> String {
    match value {
        Some(serde_json::Value::Array(items)) => {
            serde_json::to_string(items).unwrap_or_else(|_| "[]".to_string())
        }
        _ => "[]".to_string(),
    }
}

fn config_file_scan_roots_signature(home: &Path) -> String {
    fs::read_to_string(config_json_path(home))
        .ok()
        .and_then(|raw| serde_json::from_str::<serde_json::Value>(&raw).ok())
        .map(|value| scan_roots_signature(value.get("scanRoots")))
        .unwrap_or_else(|| "[]".to_string())
}

/// `config.json` 的 `scanRoots` 只能由 Rust 原生授权命令修改；其它字段允许 core 读改写保留。
fn ensure_config_scan_roots_unchanged(state: &AppState, content: &[u8]) -> Result<(), String> {
    let new_value: serde_json::Value = serde_json::from_slice(content)
        .map_err(|_| "config.json 写入内容不是有效 JSON，已拒绝写入".to_string())?;
    let new_signature = scan_roots_signature(new_value.get("scanRoots"));
    let old_signature = config_file_scan_roots_signature(&state.home);
    if new_signature != old_signature {
        return Err("scanRoots 只能通过扫描根授权命令修改，已拒绝写入 config.json".to_string());
    }
    Ok(())
}

fn is_config_target(state: &AppState, path: &str) -> bool {
    let normalized = normalize_str(path);
    let config = normalize_str(&config_json_path(&state.home).to_string_lossy());
    let settings = normalize_str(&state.settings_path.to_string_lossy());
    normalized.eq_ignore_ascii_case(&config) || normalized.eq_ignore_ascii_case(&settings)
}

fn read_or_init_config(home: &Path) -> Result<serde_json::Value, String> {
    match fs::read_to_string(config_json_path(home)) {
        Ok(raw) => serde_json::from_str(&raw)
            .map_err(|error| format!("config.json 解析失败，已取消修改以保护原文件：{error}")),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            Ok(serde_json::json!({}))
        }
        Err(error) => Err(error.to_string()),
    }
}

fn persist_config_value(home: &Path, value: &serde_json::Value) -> Result<(), String> {
    let content = serde_json::to_string_pretty(value).map_err(|error| error.to_string())?;
    atomic_write(&config_json_path(home), &format!("{content}\n"))
}

fn add_scan_root_to_config(home: &Path, normalized: &str) -> Result<(), String> {
    let mut value = read_or_init_config(home)?;
    let Some(object) = value.as_object_mut() else {
        return Err("config.json 顶层必须是对象".to_string());
    };
    let entry = object
        .entry("scanRoots")
        .or_insert_with(|| serde_json::Value::Array(Vec::new()));
    let Some(items) = entry.as_array_mut() else {
        return Err("config.json 的 scanRoots 必须是数组".to_string());
    };
    let exists = items.iter().any(|item| {
        item.get("path")
            .and_then(|path| path.as_str())
            .map(|path| normalize_str(path).eq_ignore_ascii_case(normalized))
            .unwrap_or(false)
    });
    if !exists {
        items.push(serde_json::json!({
            "path": normalized,
            "agent": "custom",
            "label": "自定义扫描根"
        }));
        persist_config_value(home, &value)?;
    }
    Ok(())
}

fn remove_scan_root_from_config(home: &Path, normalized: &str) -> Result<bool, String> {
    if !config_json_path(home).exists() {
        return Ok(false);
    }
    let mut value = read_or_init_config(home)?;
    let Some(object) = value.as_object_mut() else {
        return Err("config.json 顶层必须是对象".to_string());
    };
    let Some(items) = object.get_mut("scanRoots").and_then(|item| item.as_array_mut()) else {
        return Ok(false);
    };
    let before = items.len();
    items.retain(|item| {
        item.get("path")
            .and_then(|path| path.as_str())
            .map(|path| !normalize_str(path).eq_ignore_ascii_case(normalized))
            .unwrap_or(true)
    });
    let removed = items.len() != before;
    if removed {
        persist_config_value(home, &value)?;
    }
    Ok(removed)
}

fn add_scan_root_internal(path: &str, state: &AppState) -> Result<String, String> {
    if !Path::new(path).is_dir() {
        return Err(format!("目录不存在或不是文件夹：{path}"));
    }
    let real = canonical_string(path).unwrap_or_else(|| path.to_string());
    let normalized = normalize_str(&real);
    let had_user = state
        .user_roots
        .lock()
        .unwrap()
        .iter()
        .any(|item| item.eq_ignore_ascii_case(&normalized));
    if !had_user {
        update_user_roots(state, |roots| {
            if !roots.iter().any(|item| item.eq_ignore_ascii_case(&normalized)) {
                roots.push(normalized.clone());
            }
            Ok(())
        })?;
    }
    if let Err(error) = add_scan_root_to_config(&state.home, &normalized) {
        if !had_user {
            let _ = update_user_roots(state, |roots| {
                remove_root_from(roots, &normalized);
                Ok(())
            });
        }
        return Err(error);
    }
    let mut scan_roots = state.scan_roots.lock().unwrap();
    if !scan_roots.iter().any(|item| item.eq_ignore_ascii_case(&normalized)) {
        scan_roots.push(normalized.clone());
    }
    Ok(normalized)
}

/// 通过系统原生目录对话框授权扫描根；渲染层不能自行指定任意目录。
#[tauri::command]
async fn pick_scan_root(app: tauri::AppHandle, state: State<'_, AppState>) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let picked = app.dialog().file().blocking_pick_folder();
    let Some(file_path) = picked else {
        return Ok(None);
    };
    let path = file_path
        .into_path()
        .map_err(|error| format!("无法解析所选目录：{error}"))?
        .to_string_lossy()
        .into_owned();
    Ok(Some(add_scan_root_internal(&path, &state)?))
}

#[tauri::command]
fn list_allowed_roots(state: State<AppState>) -> Vec<String> {
    state.allowed_roots()
}

/// 仅允许移除用户添加的扫描根；同步更新桌面授权与共享 config.json。
#[tauri::command]
fn remove_scan_root(path: String, state: State<AppState>) -> Result<(), String> {
    let target = normalize_str(&path);
    let has_user = state
        .user_roots
        .lock()
        .unwrap()
        .iter()
        .any(|root| root.eq_ignore_ascii_case(&target));
    let has_scan = state
        .scan_roots
        .lock()
        .unwrap()
        .iter()
        .any(|root| root.eq_ignore_ascii_case(&target));
    let config_removed = remove_scan_root_from_config(&state.home, &target)?;
    if !has_user && !has_scan && !config_removed {
        return Err(format!("仅可移除用户添加的扫描根：{path}"));
    }
    if has_user {
        update_user_roots(&state, |roots| {
            if !remove_root_from(roots, &target) {
                return Err(format!("仅可移除用户添加的扫描根：{path}"));
            }
            Ok(())
        })?;
    }
    if has_scan || config_removed {
        remove_root_from(&mut state.scan_roots.lock().unwrap(), &target);
    }
    Ok(())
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
        let is_symbolic_link = file_type.is_symlink();
        // 链接项按目标类型上报，扫描层才能决定是否递归；失效链接两边都为 false。
        let followed = if is_symbolic_link {
            fs::metadata(entry.path()).ok()
        } else {
            None
        };
        result.push(FsEntry {
            name: entry.file_name().to_string_lossy().to_string(),
            is_file: followed.as_ref().map(|meta| meta.is_file()).unwrap_or(file_type.is_file()),
            is_directory: followed
                .as_ref()
                .map(|meta| meta.is_dir())
                .unwrap_or(file_type.is_dir()),
            is_symbolic_link,
        });
    }
    result.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(result)
}

#[tauri::command]
fn realpath(path: String, state: State<AppState>) -> Result<Option<String>, String> {
    authorize_read(&state, &path)?;
    Ok(canonical_string(&path).map(|real| normalize_str(&real)))
}

#[tauri::command]
fn read_file_bytes(path: String, state: State<AppState>) -> Result<Vec<u8>, String> {
    authorize_read(&state, &path)?;
    fs::read(&path).map_err(|error| error.to_string())
}

#[tauri::command]
fn read_text_file(path: String, state: State<AppState>) -> Result<String, String> {
    authorize_read(&state, &path)?;
    let bytes = fs::read(&path).map_err(|error| error.to_string())?;
    String::from_utf8(bytes).map_err(|_| format!("文件不是有效 UTF-8 编码：{path}"))
}

fn decode_preview(bytes: Vec<u8>, truncated: bool, path: &str) -> Result<String, String> {
    match String::from_utf8(bytes) {
        Ok(text) => Ok(text),
        Err(error) => {
            let utf8_error = error.utf8_error();
            let valid_up_to = utf8_error.valid_up_to();
            if truncated && utf8_error.error_len().is_none() && valid_up_to + 4 > error.as_bytes().len() {
                let prefix = &error.as_bytes()[..valid_up_to];
                return std::str::from_utf8(prefix)
                    .map(|text| text.to_string())
                    .map_err(|_| format!("文件不是有效 UTF-8 编码：{path}"));
            }
            Err(format!("文件不是有效 UTF-8 编码：{path}"))
        }
    }
}

/// 详情页预览上限；超过时只读取前缀并在前端显示截断提示。
const TEXT_PREVIEW_MAX_BYTES: u64 = 2 * 1024 * 1024;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TextPreview {
    text: String,
    truncated: bool,
    size: u64,
}

#[tauri::command]
fn read_text_file_preview(path: String, state: State<AppState>) -> Result<TextPreview, String> {
    authorize_read(&state, &path)?;
    let file = fs::File::open(&path).map_err(|error| error.to_string())?;
    let size = file
        .metadata()
        .map_err(|error| error.to_string())?
        .len();
    let truncated = size > TEXT_PREVIEW_MAX_BYTES;
    let mut buffer = Vec::new();
    if truncated {
        file.take(TEXT_PREVIEW_MAX_BYTES)
            .read_to_end(&mut buffer)
            .map_err(|error| error.to_string())?;
    } else {
        let mut file = file;
        file.read_to_end(&mut buffer)
            .map_err(|error| error.to_string())?;
    }
    Ok(TextPreview {
        text: decode_preview(buffer, truncated, &path)?,
        truncated,
        size,
    })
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
fn reveal_in_folder(path: String, state: State<AppState>) -> Result<(), String> {
    authorize_read(&state, &path)?;
    let target = Path::new(&path);
    let folder = if target.is_dir() {
        target.to_path_buf()
    } else {
        target
            .parent()
            .map(|parent| parent.to_path_buf())
            .ok_or_else(|| format!("无法定位所在目录：{path}"))?
    };

    #[cfg(target_os = "windows")]
    {
        Command::new("explorer")
            .arg(&folder)
            .spawn()
            .map_err(|error| format!("打开文件夹失败：{error}"))?;
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg("-R")
            .arg(&path)
            .spawn()
            .map_err(|error| format!("打开文件夹失败：{error}"))?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        Command::new("xdg-open")
            .arg(&folder)
            .spawn()
            .map_err(|error| format!("打开文件夹失败：{error}"))?;
    }
    Ok(())
}

fn wsl_homes_for(distro_path: &Path) -> Vec<String> {
    let mut homes: Vec<String> = Vec::new();
    if let Ok(entries) = fs::read_dir(distro_path.join("home")) {
        for entry in entries.flatten() {
            if entry.path().is_dir() {
                let path = entry.path().to_string_lossy().into_owned();
                if !homes.iter().any(|item| item.eq_ignore_ascii_case(&path)) {
                    homes.push(path);
                }
            }
        }
    }
    let root = distro_path.join("root");
    if root.is_dir() {
        let path = root.to_string_lossy().into_owned();
        if !homes.iter().any(|item| item.eq_ignore_ascii_case(&path)) {
            homes.push(path);
        }
    }
    homes.sort_by(|a, b| a.to_ascii_lowercase().cmp(&b.to_ascii_lowercase()));
    homes
}

#[tauri::command]
fn list_wsl_distros() -> Vec<WslDistro> {
    let mut result: Vec<WslDistro> = Vec::new();
    for prefix in ["\\\\wsl$\\", "\\\\wsl.localhost\\"] {
        let Ok(entries) = fs::read_dir(prefix) else {
            continue;
        };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            let reachable = entry.path().is_dir();
            let homes = if reachable { wsl_homes_for(&entry.path()) } else { Vec::new() };
            if let Some(existing) = result.iter_mut().find(|item| item.name.eq_ignore_ascii_case(&name)) {
                existing.reachable = existing.reachable || reachable;
                // 两个 UNC 前缀指向同一发行版时只保留首个前缀的 home，避免重复实例
                if existing.homes.is_empty() {
                    existing.homes = homes;
                }
            } else {
                result.push(WslDistro {
                    name,
                    reachable,
                    homes,
                });
            }
        }
    }
    result.sort_by(|a, b| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()));
    result
}

#[tauri::command]
fn write_text_file_atomic(
    path: String,
    content: String,
    state: State<AppState>,
) -> Result<(), String> {
    authorize_write(&state, &path)?;
    if is_config_target(&state, &path) {
        ensure_config_scan_roots_unchanged(&state, content.as_bytes())?;
    }
    atomic_write(Path::new(&path), &content)
}

#[tauri::command]
fn write_file_atomic_bytes(
    path: String,
    content: Vec<u8>,
    state: State<AppState>,
) -> Result<(), String> {
    authorize_write(&state, &path)?;
    if is_config_target(&state, &path) {
        ensure_config_scan_roots_unchanged(&state, &content)?;
    }
    atomic_write_bytes(Path::new(&path), &content)
}

#[tauri::command]
fn write_text_file_exclusive(
    path: String,
    content: String,
    state: State<AppState>,
) -> Result<bool, String> {
    use std::io::Write;
    authorize_write(&state, &path)?;
    let policy = state.policy();
    if !policy.can_exclusive_lock(&normalize_str(&path)) {
        return Err(format!("独占创建仅允许同步执行锁，已拒绝：{path}"));
    }
    let target = Path::new(&path);
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    match fs::OpenOptions::new().write(true).create_new(true).open(target) {
        Ok(mut file) => {
            if let Err(error) = file.write_all(content.as_bytes()) {
                drop(file);
                let _ = fs::remove_file(target);
                return Err(error.to_string());
            }
            Ok(true)
        }
        Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => Ok(false),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
fn remove_dir(path: String, state: State<AppState>) -> Result<(), String> {
    authorize_remove_dir(&state, &path)?;
    match fs::remove_dir_all(&path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
fn grant_hub_dir(path: String, state: State<AppState>) -> Result<(), String> {
    let normalized = normalize_str(&path);
    if !Path::new(&normalized).is_dir() {
        return Err(format!("目录不存在：{path}"));
    }
    let real = canonical_string(&normalized)
        .map(|item| normalize_str(&item))
        .unwrap_or_else(|| normalized.clone());
    let mut grants = state.hub_grants.lock().unwrap();
    for item in [normalized, real] {
        if !grants.iter().any(|grant| grant.eq_ignore_ascii_case(&item)) {
            grants.push(item);
        }
    }
    Ok(())
}

#[tauri::command]
fn create_dir(path: String, state: State<AppState>) -> Result<(), String> {
    authorize_create_dir(&state, &path)?;
    fs::create_dir_all(&path).map_err(|error| error.to_string())
}

#[tauri::command]
fn copy_file(from: String, to: String, state: State<AppState>) -> Result<(), String> {
    authorize_read(&state, &from)?;
    if is_config_target(&state, &to) {
        return Err(format!("禁止用复制命令覆盖配置文件：{to}"));
    }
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

const TRANSLATION_IMPORT_MAX_BYTES: u64 = 5 * 1024 * 1024;
const TRANSLATION_WRITE_MAX_BYTES: usize = 20 * 1024 * 1024;

/// 译文导入/导出使用「用户显式选择一次、本次会话有效」的授权，
/// 不把任意目录加入扫描根，也不扩大常规读写范围。
fn translation_granted(state: &AppState, path: &str) -> bool {
    let normalized = normalize_str(path);
    let grants = state.translation_grants.lock().unwrap();
    if !grants.iter().any(|item| item.eq_ignore_ascii_case(&normalized)) {
        return false;
    }
    let resolved = resolve_path(&normalized, &canonical_string);
    grants.iter().any(|item| item.eq_ignore_ascii_case(&resolved))
}

#[tauri::command]
fn grant_translation_file(path: String, state: State<AppState>) -> Result<(), String> {
    let normalized = normalize_str(&path);
    if !normalized.to_ascii_lowercase().ends_with(".json") {
        return Err(format!("译文文件必须是 .json：{path}"));
    }
    let parent = Path::new(&normalized)
        .parent()
        .ok_or_else(|| format!("路径无效：{path}"))?;
    if !parent.is_dir() {
        return Err(format!("目录不存在：{}", parent.display()));
    }
    // 只记录「真实父目录 + 文件名」别名，文件自身为链接时解析结果会偏离别名而被拒绝。
    let parent_real = canonical_string(&parent.to_string_lossy())
        .map(|item| normalize_str(&item))
        .unwrap_or_else(|| normalize_str(&parent.to_string_lossy()));
    let name = Path::new(&normalized)
        .file_name()
        .map(|item| item.to_string_lossy().into_owned())
        .ok_or_else(|| format!("路径无效：{path}"))?;
    let alias = join(&parent_real, &name);
    let mut grants = state.translation_grants.lock().unwrap();
    for item in [normalized, alias] {
        if !grants.iter().any(|grant| grant.eq_ignore_ascii_case(&item)) {
            grants.push(item);
        }
    }
    Ok(())
}

#[tauri::command]
fn read_translation_file(path: String, state: State<AppState>) -> Result<String, String> {
    if !translation_granted(&state, &path) {
        return Err(format!("译文文件未授权或经链接指向授权范围之外：{path}"));
    }
    let meta = fs::metadata(&path).map_err(|error| error.to_string())?;
    if !meta.is_file() {
        return Err(format!("不是文件：{path}"));
    }
    if meta.len() > TRANSLATION_IMPORT_MAX_BYTES {
        return Err(format!("译文文件超过 5 MB：{path}"));
    }
    let bytes = fs::read(&path).map_err(|error| error.to_string())?;
    String::from_utf8(bytes).map_err(|_| format!("译文文件不是 UTF-8 编码：{path}"))
}

#[tauri::command]
fn write_translation_file(
    path: String,
    content: String,
    state: State<AppState>,
) -> Result<(), String> {
    if !translation_granted(&state, &path) {
        return Err(format!("译文文件未授权或经链接指向授权范围之外：{path}"));
    }
    if content.len() > TRANSLATION_WRITE_MAX_BYTES {
        return Err("译文内容超过 20 MB".to_string());
    }
    atomic_write(Path::new(&path), &content)
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct GitStatus {
    branch: String,
    dirty: usize,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct CopyDirResult {
    files: usize,
}

fn authorize_source_cache(state: &AppState, path: &str) -> Result<(), String> {
    let home = state.home.to_string_lossy();
    if !is_under_manage_subdir(path, &home, "cache/sources") {
        return Err(format!("源缓存路径必须在 ~/.manage-skills/cache/sources 下：{path}"));
    }
    authorize_internal_create_dir(state, path)
}

fn authorize_target_clone(state: &AppState, path: &str) -> Result<(), String> {
    let home = state.home.to_string_lossy();
    if !is_under_manage_subdir(path, &home, "target") {
        // 允许用户把目标 clone 放在 ~/.manage-skills 下其它位置，但仍拒绝写出 manage 目录
        if !is_under_manage_subdir(path, &home, "") {
            return Err(format!("目标仓库路径必须在 ~/.manage-skills 下：{path}"));
        }
    }
    authorize_internal_create_dir(state, path)
}

fn run_git(args: &[String]) -> Result<std::process::Output, String> {
    let output = Command::new("git")
        .args(args)
        .env("GIT_ALLOW_PROTOCOL", "https:http:ssh:git")
        .output()
        .map_err(|error| format!("无法执行 git：{error}"))?;
    if output.status.success() {
        Ok(output)
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        Err(if stderr.is_empty() {
            format!("git 命令失败：{:?}", args)
        } else {
            stderr
        })
    }
}

#[tauri::command]
fn git_source_clone(url: String, dir: String, state: State<AppState>) -> Result<(), String> {
    if !git_policy::is_allowed_git_url(&url) {
        return Err("git 地址不合法（仅支持 https/http/ssh/git 或 git@host:path，不允许 file 协议）".to_string());
    }
    authorize_source_cache(&state, &dir)?;
    if Path::new(&dir).exists() {
        return Err(format!("目录已存在：{dir}"));
    }
    if let Some(parent) = Path::new(&dir).parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    run_git(&[
        "clone".to_string(),
        "--".to_string(),
        url,
        dir,
    ])
    .map(|_| ())
}

#[tauri::command]
fn git_source_pull(dir: String, state: State<AppState>) -> Result<(), String> {
    authorize_source_cache(&state, &dir)?;
    run_git(&[
        "-C".to_string(),
        dir,
        "pull".to_string(),
        "--ff-only".to_string(),
    ])
    .map(|_| ())
}

#[tauri::command]
fn git_source_head(dir: String, state: State<AppState>) -> Result<String, String> {
    authorize_source_cache(&state, &dir)?;
    let output = run_git(&[
        "-C".to_string(),
        dir,
        "rev-parse".to_string(),
        "HEAD".to_string(),
    ])?;
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

#[tauri::command]
fn git_source_diff(
    dir: String,
    from: String,
    to: String,
    state: State<AppState>,
) -> Result<Vec<String>, String> {
    authorize_source_cache(&state, &dir)?;
    if !git_policy::is_safe_rev(&from) || !git_policy::is_safe_rev(&to) {
        return Err("非法的 revision 参数".to_string());
    }
    let output = run_git(&[
        "-C".to_string(),
        dir,
        "diff".to_string(),
        "--name-only".to_string(),
        from,
        to,
        "--".to_string(),
    ])?;
    Ok(String::from_utf8_lossy(&output.stdout)
        .lines()
        .map(|line| line.trim().to_string())
        .filter(|line| !line.is_empty())
        .collect())
}

fn authorize_git_status(state: &AppState, path: &str) -> Result<(), String> {
    let home = state.home.to_string_lossy();
    let normalized = normalize_str(path);
    if is_under_manage_subdir(&normalized, &home, "cache/sources")
        || is_under_manage_subdir(&normalized, &home, "target")
    {
        authorize_read(state, &normalized)
    } else {
        Err(format!("git_status 仅允许源缓存或目标仓库目录：{path}"))
    }
}

#[tauri::command]
fn git_status(dir: String, state: State<AppState>) -> Result<GitStatus, String> {
    authorize_git_status(&state, &dir)?;
    let branch = run_git(&[
        "-C".to_string(),
        dir.clone(),
        "rev-parse".to_string(),
        "--abbrev-ref".to_string(),
        "HEAD".to_string(),
    ])?;
    let status = run_git(&["-C".to_string(), dir, "status".to_string(), "--porcelain".to_string()])?;
    Ok(GitStatus {
        branch: String::from_utf8_lossy(&branch.stdout).trim().to_string(),
        dirty: String::from_utf8_lossy(&status.stdout)
            .lines()
            .filter(|line| !line.trim().is_empty())
            .count(),
    })
}

fn copy_dir_recursive(from: &Path, to: &Path) -> Result<usize, String> {
    fs::create_dir_all(to).map_err(|error| error.to_string())?;
    let mut files = 0usize;
    for entry in fs::read_dir(from).map_err(|error| error.to_string())? {
        let entry = entry.map_err(|error| error.to_string())?;
        let meta = fs::symlink_metadata(entry.path()).map_err(|error| error.to_string())?;
        if meta.file_type().is_symlink() {
            continue;
        }
        let target = to.join(entry.file_name());
        if meta.is_dir() {
            files += copy_dir_recursive(&entry.path(), &target)?;
        } else if meta.is_file() {
            fs::copy(entry.path(), &target).map_err(|error| error.to_string())?;
            files += 1;
        }
    }
    Ok(files)
}

#[tauri::command]
fn copy_dir(
    from: String,
    to: String,
    replace: bool,
    state: State<AppState>,
) -> Result<CopyDirResult, String> {
    authorize_read(&state, &from)?;
    authorize_target_clone(&state, &to)?;
    let to_path = Path::new(&to);
    let parent = to_path
        .parent()
        .ok_or_else(|| format!("目标目录没有父目录：{to}"))?;
    fs::create_dir_all(parent).map_err(|error| error.to_string())?;

    let seq = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let tmp = parent.join(format!(".tmp-{}-{seq}", std::process::id()));
    let _ = fs::remove_dir_all(&tmp);
    let files = copy_dir_recursive(Path::new(&from), &tmp)?;

    let mut backup: Option<PathBuf> = None;
    if replace && to_path.exists() {
        let stamp = std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|item| item.as_millis())
            .unwrap_or(0);
        let backup_dir = state
            .home
            .join(MANAGE_DIR)
            .join("backups")
            .join(format!("promote-{stamp}"));
        fs::create_dir_all(&backup_dir).map_err(|error| error.to_string())?;
        let name = to_path
            .file_name()
            .map(|item| item.to_string_lossy().into_owned())
            .unwrap_or_else(|| "skill".to_string());
        let target = backup_dir.join(name);
        fs::rename(to_path, &target).map_err(|error| error.to_string())?;
        backup = Some(target);
    }

    if let Err(error) = fs::rename(&tmp, to_path) {
        if let Some(target) = &backup {
            let _ = fs::rename(target, to_path);
        }
        let _ = fs::remove_dir_all(&tmp);
        return Err(error.to_string());
    }
    Ok(CopyDirResult { files })
}

const EMBEDDING_KEY_TARGET: &str = "manage-skills:embedding-api-key";
const EMBEDDING_KEY_USER: &str = "embedding-api-key";

#[tauri::command]
fn embedding_key_set(key: String) -> Result<(), String> {
    cred::set(EMBEDDING_KEY_TARGET, EMBEDDING_KEY_USER, &key)
}

#[tauri::command]
fn embedding_key_get() -> Result<Option<String>, String> {
    cred::get(EMBEDDING_KEY_TARGET)
}

#[tauri::command]
fn embedding_key_clear() -> Result<(), String> {
    cred::clear(EMBEDDING_KEY_TARGET)
}

fn main() {
    let home = home_dir();
    let settings_path = home.join(MANAGE_DIR).join("desktop-settings.json");
    let user_roots = load_user_roots(&settings_path);
    let scan_roots = load_scan_roots(&home);
    let state = AppState {
        home,
        user_roots: Mutex::new(user_roots),
        scan_roots: Mutex::new(scan_roots),
        settings_path,
        translation_grants: Mutex::new(Vec::new()),
        hub_grants: Mutex::new(Vec::new()),
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(state)
        .invoke_handler(tauri::generate_handler![
            app_paths,
            pick_scan_root,
            list_allowed_roots,
            remove_scan_root,
            reload_scan_roots,
            read_dir,
            realpath,
            read_file_bytes,
            read_text_file,
            read_text_file_preview,
            stat,
            reveal_in_folder,
            list_wsl_distros,
            write_text_file_atomic,
            write_file_atomic_bytes,
            write_text_file_exclusive,
            create_dir,
            copy_file,
            remove_file,
            remove_dir,
            grant_hub_dir,
            grant_translation_file,
            read_translation_file,
            write_translation_file,
            git_source_clone,
            git_source_pull,
            git_source_head,
            git_source_diff,
            git_status,
            copy_dir,
            embedding_key_set,
            embedding_key_get,
            embedding_key_clear
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
