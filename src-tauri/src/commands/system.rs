use serde::Serialize;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_opener::OpenerExt;

#[derive(Debug, Serialize)]
pub struct AppInfo {
    pub name: String,
    pub version: String,
    pub phase: String,
    pub platform: String,
}

#[derive(Debug, Serialize)]
pub struct WebClipperFolderInfo {
    pub exists: bool,
    pub path: String,
}

#[tauri::command]
pub fn get_app_info() -> AppInfo {
    AppInfo {
        name: "ECHO Knowledge".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        phase: "V1.0.0 Release".to_string(),
        platform: std::env::consts::OS.to_string(),
    }
}

pub fn resolve_web_clipper_path_from_roots<
    P1: AsRef<std::path::Path>,
    P2: AsRef<std::path::Path>,
>(
    resource_dir: Option<P1>,
    cwd: Option<P2>,
) -> Option<PathBuf> {
    // 1. Production bundle resource directory:
    // Check candidate 1: $RESOURCE_DIR/extensions/web-clipper/
    // Check candidate 2: $RESOURCE_DIR/_up_/extensions/web-clipper/
    // Check candidate 3: $RESOURCE_DIR/web-clipper/
    if let Some(res_dir) = resource_dir {
        let candidate1 = res_dir.as_ref().join("extensions").join("web-clipper");
        if candidate1.join("manifest.json").is_file() {
            return Some(candidate1);
        }

        let candidate_up = res_dir
            .as_ref()
            .join("_up_")
            .join("extensions")
            .join("web-clipper");
        if candidate_up.join("manifest.json").is_file() {
            return Some(candidate_up);
        }

        let candidate2 = res_dir.as_ref().join("web-clipper");
        if candidate2.join("manifest.json").is_file() {
            return Some(candidate2);
        }
    }

    // 2. Local development checkout path relative to current executable or working dir
    if let Some(working_dir) = cwd {
        let dev_path = working_dir.as_ref().join("extensions").join("web-clipper");
        if dev_path.join("manifest.json").is_file() {
            return Some(dev_path);
        }
        // In case current dir is src-tauri
        let parent_dev = working_dir
            .as_ref()
            .join("..")
            .join("extensions")
            .join("web-clipper");
        if parent_dev.join("manifest.json").is_file() {
            return Some(parent_dev);
        }
    }

    None
}

pub fn resolve_web_clipper_path(app: &AppHandle) -> Option<PathBuf> {
    let res_dir = app.path().resource_dir().ok();
    let cwd = std::env::current_dir().ok();
    resolve_web_clipper_path_from_roots(res_dir.as_deref(), cwd.as_deref())
}

#[tauri::command]
pub fn get_web_clipper_folder_info(app: AppHandle) -> WebClipperFolderInfo {
    match resolve_web_clipper_path(&app) {
        Some(path) => WebClipperFolderInfo {
            exists: true,
            path: path.to_string_lossy().to_string(),
        },
        None => WebClipperFolderInfo {
            exists: false,
            path: String::new(),
        },
    }
}

#[tauri::command]
pub async fn open_web_clipper_folder(app: AppHandle) -> Result<String, String> {
    let folder = resolve_web_clipper_path(&app)
        .ok_or_else(|| "Web Clipper extension directory was not found on disk.".to_string())?;

    let folder_str = folder.to_string_lossy().to_string();
    app.opener()
        .reveal_item_in_dir(&folder_str)
        .map_err(|e| format!("Failed to open folder in explorer: {}", e))?;

    Ok(folder_str)
}

#[tauri::command]
pub async fn is_autostart_enabled(app: AppHandle) -> Result<bool, String> {
    let autostart = app.autolaunch();
    autostart
        .is_enabled()
        .map_err(|e| format!("Failed to query autostart status: {}", e))
}

#[tauri::command]
pub async fn enable_autostart(app: AppHandle) -> Result<(), String> {
    let autostart = app.autolaunch();
    autostart
        .enable()
        .map_err(|e| format!("Failed to enable autostart: {}", e))
}

#[tauri::command]
pub async fn disable_autostart(app: AppHandle) -> Result<(), String> {
    let autostart = app.autolaunch();
    autostart
        .disable()
        .map_err(|e| format!("Failed to disable autostart: {}", e))
}
