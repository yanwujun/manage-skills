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
    is_under_manage_subdir, join, merge_roots, normalize_str, parent_is_under,
    paths_overlap, remove_root as remove_root_from, resolve_path, split_parent, Policy,
    MANAGE_DIR,
};
use serde::{Deserialize, Serialize};
use tauri::State;

static TMP_SEQ: AtomicU64 = AtomicU64::new(0);

/// 解码 Windows 凭据 blob；空指针或 0 长度视为无凭据，避免用空指针构造切片。
#[cfg(any(windows, test))]
fn decode_credential_blob(blob: *const u8, size: u32) -> Option<String> {
    if blob.is_null() || size == 0 {
        return None;
    }
    let bytes = unsafe { std::slice::from_raw_parts(blob, size as usize) };
    Some(String::from_utf8_lossy(bytes).into_owned())
}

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
        if pointer.is_null() {
            return Ok(None);
        }
        let credential = unsafe { &*pointer };
        let secret = super::decode_credential_blob(
            credential.credential_blob,
            credential.credential_blob_size,
        );
        unsafe { CredFree(pointer as *mut c_void) };
        Ok(secret)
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

/// 桌面端读取文件统一上限：2 MiB（与文本预览、主题洞察一致）。
const MAX_FILE_BYTES: u64 = 2 * 1024 * 1024;

/// 读取前校验大小；超限返回明确错误，不把超大文件整体读入内存。
fn check_read_size(path: &str, size: u64) -> Result<(), String> {
    if size > MAX_FILE_BYTES {
        Err(format!("文件超过 2 MB 大小上限，已拒绝读取：{path}"))
    } else {
        Ok(())
    }
}

fn ensure_within_read_limit(path: &str) -> Result<(), String> {
    let meta = fs::metadata(path).map_err(|error| error.to_string())?;
    check_read_size(path, meta.len())
}

#[tauri::command]
fn read_file_bytes(path: String, state: State<AppState>) -> Result<Vec<u8>, String> {
    authorize_read(&state, &path)?;
    ensure_within_read_limit(&path)?;
    fs::read(&path).map_err(|error| error.to_string())
}

#[tauri::command]
fn read_text_file(path: String, state: State<AppState>) -> Result<String, String> {
    authorize_read(&state, &path)?;
    ensure_within_read_limit(&path)?;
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
    let truncated = size > MAX_FILE_BYTES;
    let mut buffer = Vec::new();
    if truncated {
        file.take(MAX_FILE_BYTES)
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

/// 记录用户通过原生选择器选中的 hub 目录（归一化路径 + canonical 别名）。
fn grant_hub_dir_internal(path: &str, state: &AppState) -> Result<String, String> {
    let normalized = normalize_str(path);
    if !Path::new(&normalized).is_dir() {
        return Err(format!("目录不存在：{path}"));
    }
    let real = canonical_string(&normalized)
        .map(|item| normalize_str(&item))
        .unwrap_or_else(|| normalized.clone());
    let mut grants = state.hub_grants.lock().unwrap();
    for item in [normalized.clone(), real] {
        if !grants.iter().any(|grant| grant.eq_ignore_ascii_case(&item)) {
            grants.push(item);
        }
    }
    Ok(normalized)
}

/// 通过系统原生目录对话框授权本地 hub 目录；取消返回 null。
#[tauri::command]
async fn pick_hub_dir(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<Option<String>, String> {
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
    grant_hub_dir_internal(&path, &state).map(Some)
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

/// 校验并记录用户通过原生选择器选中的译文 JSON 文件（归一化路径 + 真实父目录别名）。
fn grant_translation_file_internal(path: &str, state: &AppState) -> Result<String, String> {
    let normalized = normalize_str(path);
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
    for item in [normalized.clone(), alias] {
        if !grants.iter().any(|grant| grant.eq_ignore_ascii_case(&item)) {
            grants.push(item);
        }
    }
    Ok(normalized)
}

/// 通过系统原生对话框授权译文 JSON 文件：import 选择打开文件，export 选择保存路径；取消返回 null。
#[tauri::command]
async fn pick_translation_file(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    mode: String,
) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let picked = match mode.as_str() {
        "import" => app
            .dialog()
            .file()
            .add_filter("JSON", &["json"])
            .blocking_pick_file(),
        "export" => app
            .dialog()
            .file()
            .add_filter("JSON", &["json"])
            .set_file_name("translations-pending.json")
            .blocking_save_file(),
        other => return Err(format!("不支持的译文选择模式：{other}")),
    };
    let Some(file_path) = picked else {
        return Ok(None);
    };
    let path = file_path
        .into_path()
        .map_err(|error| format!("无法解析所选文件：{error}"))?
        .to_string_lossy()
        .into_owned();
    grant_translation_file_internal(&path, &state).map(Some)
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

#[derive(Serialize, Clone, Debug)]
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

/// 允许目标 clone 的根：`~/.manage-skills` 及其真实位置（主目录/目录本身可能是链接）。
fn target_clone_roots(state: &AppState) -> Vec<String> {
    let manage = normalize_str(&state.home.join(MANAGE_DIR).to_string_lossy());
    let real = resolve_path(&manage, &canonical_string);
    if real.eq_ignore_ascii_case(&manage) {
        vec![manage]
    } else {
        vec![manage, real]
    }
}

fn authorize_target_clone(state: &AppState, path: &str) -> Result<(), String> {
    let home = state.home.to_string_lossy();
    let normalized = normalize_str(path);
    if !is_under_manage_subdir(&normalized, &home, "target")
        && !is_under_manage_subdir(&normalized, &home, "")
    {
        return Err(format!("目标仓库路径必须在 ~/.manage-skills 下：{path}"));
    }
    authorize_internal_create_dir(state, &normalized)?;
    let resolved = resolve_path(&normalized, &canonical_string);
    let roots = target_clone_roots(state);
    let normalized_parent_ok = roots.iter().any(|root| parent_is_under(&normalized, root));
    let resolved_parent_ok = roots.iter().any(|root| parent_is_under(&resolved, root));
    if !normalized_parent_ok || !resolved_parent_ok {
        return Err(format!(
            "目标目录的父目录必须在 ~/.manage-skills 内（不能直接替换 ~/.manage-skills 本身）：{path}"
        ));
    }
    Ok(())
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

/// 暂存目录守卫：复制失败或发生 panic 时自动清理，成功替换后调用 `disarm` 保留目标。
struct TempDirGuard {
    path: PathBuf,
    keep: bool,
}

impl TempDirGuard {
    fn new(path: PathBuf) -> Self {
        Self { path, keep: false }
    }

    fn disarm(&mut self) {
        self.keep = true;
    }
}

impl Drop for TempDirGuard {
    fn drop(&mut self) {
        if !self.keep {
            let _ = fs::remove_dir_all(&self.path);
        }
    }
}

fn copy_dir_checked(
    state: &AppState,
    from: &str,
    to: &str,
    replace: bool,
) -> Result<CopyDirResult, String> {
    let from_normalized = normalize_str(from);
    let to_normalized = normalize_str(to);
    // 所有授权与包含关系校验必须发生在任何 create_dir_all/暂存目录创建之前。
    authorize_read(state, &from_normalized)?;
    authorize_target_clone(state, &to_normalized)?;
    let from_real = resolve_path(&from_normalized, &canonical_string);
    let to_real = resolve_path(&to_normalized, &canonical_string);
    if paths_overlap(&from_normalized, &to_normalized) || paths_overlap(&from_real, &to_real) {
        return Err(format!("来源与目标目录不能相同或互相包含：{from} -> {to}"));
    }
    let from_meta =
        fs::metadata(&from_normalized).map_err(|error| format!("无法读取来源目录：{error}"))?;
    if !from_meta.is_dir() {
        return Err(format!("来源不是目录：{from}"));
    }

    let from_path = Path::new(&from_normalized);
    let to_path = Path::new(&to_normalized);
    let parent = to_path
        .parent()
        .ok_or_else(|| format!("目标目录没有父目录：{to}"))?;
    fs::create_dir_all(parent).map_err(|error| error.to_string())?;

    let seq = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let tmp = parent.join(format!(".tmp-{}-{seq}", std::process::id()));
    let _ = fs::remove_dir_all(&tmp);
    let mut tmp_guard = TempDirGuard::new(tmp.clone());
    let files = copy_dir_recursive(from_path, &tmp)?;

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
        return Err(error.to_string());
    }
    tmp_guard.disarm();
    Ok(CopyDirResult { files })
}

#[tauri::command]
fn copy_dir(
    from: String,
    to: String,
    replace: bool,
    state: State<AppState>,
) -> Result<CopyDirResult, String> {
    copy_dir_checked(&state, &from, &to, replace)
}

const EMBEDDING_KEY_TARGET: &str = "manage-skills:embedding-api-key";
const EMBEDDING_KEY_USER: &str = "embedding-api-key";

/// 拒绝空串与仅空白 key；非空 key 原样保存，不自动 trim。
fn validate_embedding_key(key: &str) -> Result<(), String> {
    if key.trim().is_empty() {
        return Err("API Key 不能为空或仅包含空白字符".to_string());
    }
    Ok(())
}

#[tauri::command]
fn embedding_key_set(key: String) -> Result<(), String> {
    validate_embedding_key(&key)?;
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
            pick_hub_dir,
            pick_translation_file,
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validate_embedding_key_rejects_empty_and_whitespace() {
        assert!(validate_embedding_key("").is_err());
        assert!(validate_embedding_key("  \t\n ").is_err());
        assert!(validate_embedding_key("sk-abc").is_ok());
        // 非空 key 原样通过校验，不自动 trim
        assert!(validate_embedding_key(" sk-abc ").is_ok());
        // 命令层同样在调用系统凭据前拒绝，不会修改系统凭据
        assert!(embedding_key_set(String::new()).is_err());
        assert!(embedding_key_set("   ".to_string()).is_err());
    }

    #[test]
    fn decode_credential_blob_handles_null_and_empty() {
        assert_eq!(decode_credential_blob(std::ptr::null(), 0), None);
        let bytes = b"secret-key";
        assert_eq!(decode_credential_blob(bytes.as_ptr(), 0), None);
        assert_eq!(
            decode_credential_blob(bytes.as_ptr(), bytes.len() as u32),
            Some("secret-key".to_string())
        );
    }

    #[test]
    fn check_read_size_allows_limit_and_rejects_above() {
        assert!(check_read_size("a.md", MAX_FILE_BYTES).is_ok());
        let error = check_read_size("a.md", MAX_FILE_BYTES + 1).unwrap_err();
        assert!(error.contains("2 MB"));
        assert!(error.contains("a.md"));
    }

    #[cfg(windows)]
    struct TempHome(PathBuf);

    #[cfg(windows)]
    impl TempHome {
        fn new(tag: &str) -> Self {
            let seq = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
            let path =
                std::env::temp_dir().join(format!("msk-copy-{tag}-{}-{seq}", std::process::id()));
            let _ = fs::remove_dir_all(&path);
            fs::create_dir_all(&path).unwrap();
            Self(path)
        }

        fn state(&self) -> AppState {
            AppState {
                home: self.0.clone(),
                user_roots: Mutex::new(Vec::new()),
                scan_roots: Mutex::new(Vec::new()),
                settings_path: self.0.join(MANAGE_DIR).join("desktop-settings.json"),
                translation_grants: Mutex::new(Vec::new()),
                hub_grants: Mutex::new(Vec::new()),
            }
        }
    }

    #[cfg(windows)]
    impl Drop for TempHome {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[cfg(windows)]
    fn write_skill(dir: &Path, text: &str) {
        fs::create_dir_all(dir).unwrap();
        fs::write(dir.join("SKILL.md"), text).unwrap();
    }

    #[cfg(windows)]
    fn assert_no_tmp_entries(dir: &Path) {
        for entry in fs::read_dir(dir).unwrap() {
            let name = entry.unwrap().file_name().to_string_lossy().into_owned();
            assert!(!name.starts_with(".tmp-"), "残留暂存目录：{name}");
        }
    }

    #[cfg(windows)]
    #[test]
    fn copy_dir_rejects_equal_and_overlapping_paths() {
        let temp = TempHome::new("overlap");
        let state = temp.state();
        let source = temp.0.join(MANAGE_DIR).join("source").join("demo");
        write_skill(&source, "body");
        let from = source.to_string_lossy().into_owned();
        let nested = source.join("nested");
        let error = copy_dir_checked(&state, &from, &nested.to_string_lossy(), false).unwrap_err();
        assert!(error.contains("互相包含"));
        assert!(!nested.exists());
        assert_no_tmp_entries(&source);

        let parent = source.parent().unwrap();
        let error = copy_dir_checked(&state, &from, &parent.to_string_lossy(), false).unwrap_err();
        assert!(error.contains("互相包含"));
        assert_no_tmp_entries(parent);

        let error = copy_dir_checked(&state, &from, &from, false).unwrap_err();
        assert!(error.contains("互相包含"));
        assert_no_tmp_entries(parent);
    }

    #[cfg(windows)]
    #[test]
    fn copy_dir_rejects_manage_root_without_home_tmp() {
        let temp = TempHome::new("root");
        let state = temp.state();
        let source = temp.0.join(".claude").join("skills").join("demo");
        write_skill(&source, "body");
        let manage = temp.0.join(MANAGE_DIR);
        let error = copy_dir_checked(
            &state,
            &source.to_string_lossy(),
            &manage.to_string_lossy(),
            false,
        )
        .unwrap_err();
        assert!(error.contains("父目录"));
        assert!(!manage.exists());
        assert_no_tmp_entries(&temp.0);
    }

    #[cfg(windows)]
    #[test]
    fn copy_dir_rejects_outside_target_and_missing_source() {
        let temp = TempHome::new("outside");
        let state = temp.state();
        let source = temp.0.join(".claude").join("skills").join("demo");
        write_skill(&source, "body");
        let outside = temp.0.join("outside-target");
        let error = copy_dir_checked(
            &state,
            &source.to_string_lossy(),
            &outside.to_string_lossy(),
            false,
        )
        .unwrap_err();
        assert!(error.contains("目标仓库路径"));
        assert!(!outside.exists());
        assert_no_tmp_entries(&temp.0);

        let missing = temp.0.join(".claude").join("skills").join("missing");
        let target = temp
            .0
            .join(MANAGE_DIR)
            .join("target")
            .join("hub")
            .join("kept")
            .join("demo");
        let error = copy_dir_checked(
            &state,
            &missing.to_string_lossy(),
            &target.to_string_lossy(),
            false,
        )
        .unwrap_err();
        assert!(error.contains("无法读取来源目录"));
        assert!(!target.exists());
        assert!(!target.parent().unwrap().exists());
    }

    #[cfg(windows)]
    #[test]
    fn copy_dir_copies_and_replaces_with_backup() {
        let temp = TempHome::new("ok");
        let state = temp.state();
        let source = temp.0.join(".claude").join("skills").join("demo");
        write_skill(&source, "v1");
        let target = temp
            .0
            .join(MANAGE_DIR)
            .join("target")
            .join("hub")
            .join("kept")
            .join("demo");
        let from = source.to_string_lossy().into_owned();
        let to = target.to_string_lossy().into_owned();

        let result = copy_dir_checked(&state, &from, &to, false).unwrap();
        assert_eq!(result.files, 1);
        assert_eq!(fs::read_to_string(target.join("SKILL.md")).unwrap(), "v1");
        assert_no_tmp_entries(target.parent().unwrap());

        write_skill(&source, "v2");
        let result = copy_dir_checked(&state, &from, &to, true).unwrap();
        assert_eq!(result.files, 1);
        assert_eq!(fs::read_to_string(target.join("SKILL.md")).unwrap(), "v2");
        assert_no_tmp_entries(target.parent().unwrap());

        let backups = temp.0.join(MANAGE_DIR).join("backups");
        let dirs: Vec<PathBuf> = fs::read_dir(&backups)
            .unwrap()
            .map(|entry| entry.unwrap().path())
            .collect();
        assert_eq!(dirs.len(), 1);
        let backup_name = dirs[0].file_name().unwrap().to_string_lossy().into_owned();
        assert!(backup_name.starts_with("promote-"));
        assert_eq!(
            fs::read_to_string(dirs[0].join("demo").join("SKILL.md")).unwrap(),
            "v1"
        );
    }

    #[cfg(windows)]
    #[test]
    fn copy_dir_failure_cleans_staging_dir_and_keeps_existing_target() {
        let temp = TempHome::new("cleanup");
        let state = temp.state();
        let source = temp.0.join(".claude").join("skills").join("demo");
        write_skill(&source, "new");
        let target = temp
            .0
            .join(MANAGE_DIR)
            .join("target")
            .join("hub")
            .join("kept")
            .join("demo");
        write_skill(&target, "old");
        // replace=false 且目标已存在：暂存复制完成后重命名失败，应清理暂存且保留旧目标
        let error = copy_dir_checked(
            &state,
            &source.to_string_lossy(),
            &target.to_string_lossy(),
            false,
        )
        .unwrap_err();
        assert!(!error.is_empty());
        assert_eq!(fs::read_to_string(target.join("SKILL.md")).unwrap(), "old");
        assert_no_tmp_entries(target.parent().unwrap());
    }

    #[cfg(windows)]
    #[test]
    fn grant_hub_dir_records_normalized_and_canonical_aliases() {
        let temp = TempHome::new("hub-grant");
        let state = temp.state();
        let hub = temp.0.join("hub");
        fs::create_dir_all(&hub).unwrap();
        let raw = format!("{}/", hub.to_string_lossy()).replace('\\', "/");
        let granted = grant_hub_dir_internal(&raw, &state).unwrap();
        let expected = normalize_str(&hub.to_string_lossy());
        assert_eq!(granted, expected);
        assert!(hub_granted(&state, &expected));
        let real = normalize_str(&fs::canonicalize(&hub).unwrap().to_string_lossy());
        assert!(state
            .hub_grants
            .lock()
            .unwrap()
            .iter()
            .any(|item| item.eq_ignore_ascii_case(&real)));
        let not_dir = temp.0.join("note.txt");
        fs::write(&not_dir, "x").unwrap();
        assert!(grant_hub_dir_internal(&not_dir.to_string_lossy(), &state).is_err());
    }

    #[cfg(windows)]
    #[test]
    fn grant_translation_file_validates_extension_and_records_alias() {
        let temp = TempHome::new("translation-grant");
        let state = temp.state();
        let dir = temp.0.join("translations");
        fs::create_dir_all(&dir).unwrap();
        let file = dir.join("pending.json");
        let granted = grant_translation_file_internal(&file.to_string_lossy(), &state).unwrap();
        assert_eq!(granted, normalize_str(&file.to_string_lossy()));
        assert!(translation_granted(&state, &granted));
        let alias = join(
            &normalize_str(&fs::canonicalize(&dir).unwrap().to_string_lossy()),
            "pending.json",
        );
        assert!(state
            .translation_grants
            .lock()
            .unwrap()
            .iter()
            .any(|item| item.eq_ignore_ascii_case(&alias)));

        let txt = dir.join("pending.txt");
        assert!(grant_translation_file_internal(&txt.to_string_lossy(), &state).is_err());
        let missing = dir.join("nested").join("pending.json");
        assert!(grant_translation_file_internal(&missing.to_string_lossy(), &state).is_err());
    }
}
