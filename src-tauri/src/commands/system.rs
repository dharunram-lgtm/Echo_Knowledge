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

#[derive(Debug, Serialize)]
pub struct WindowsAccentColor {
    pub hex: String,
    pub r: u8,
    pub g: u8,
    pub b: u8,
    pub source: String,
}

#[cfg(target_os = "windows")]
mod win_accent {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::ptr;

    type HKEY = isize;
    const HKEY_CURRENT_USER: HKEY = -2147483647isize; // 0x80000001u32 as i32 as isize
    const RRF_RT_REG_DWORD: u32 = 0x0000_0010;
    const ERROR_SUCCESS: i32 = 0;

    #[link(name = "advapi32")]
    unsafe extern "system" {
        fn RegGetValueW(
            hkey: HKEY,
            lp_sub_key: *const u16,
            lp_value: *const u16,
            dw_flags: u32,
            pdw_type: *mut u32,
            pv_data: *mut u8,
            pcb_data: *mut u32,
        ) -> i32;
    }

    fn to_wide_null(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(std::iter::once(0)).collect()
    }

    fn read_dwm_dword(value_name: &str) -> Option<u32> {
        let sub_key = to_wide_null("Software\\Microsoft\\Windows\\DWM");
        let value = to_wide_null(value_name);
        let mut data: u32 = 0;
        let mut data_size: u32 = std::mem::size_of::<u32>() as u32;

        let status = unsafe {
            RegGetValueW(
                HKEY_CURRENT_USER,
                sub_key.as_ptr(),
                value.as_ptr(),
                RRF_RT_REG_DWORD,
                ptr::null_mut(),
                (&mut data as *mut u32).cast::<u8>(),
                &mut data_size,
            )
        };

        if status == ERROR_SUCCESS && data_size == 4 {
            Some(data)
        } else {
            None
        }
    }

    pub fn read_accent_rgb() -> Option<(u8, u8, u8)> {
        // HKCU\Software\Microsoft\Windows\DWM\AccentColor is stored as 0xAABBGGRR
        if let Some(abgr) = read_dwm_dword("AccentColor") {
            let r = (abgr & 0xFF) as u8;
            let g = ((abgr >> 8) & 0xFF) as u8;
            let b = ((abgr >> 16) & 0xFF) as u8;
            return Some((r, g, b));
        }

        // Secondary fallback: ColorizationColor is stored as 0xAARRGGBB
        if let Some(argb) = read_dwm_dword("ColorizationColor") {
            let r = ((argb >> 16) & 0xFF) as u8;
            let g = ((argb >> 8) & 0xFF) as u8;
            let b = (argb & 0xFF) as u8;
            return Some((r, g, b));
        }

        None
    }
}

#[tauri::command]
pub fn get_windows_accent_color() -> Option<WindowsAccentColor> {
    #[cfg(target_os = "windows")]
    {
        win_accent::read_accent_rgb().map(|(r, g, b)| WindowsAccentColor {
            hex: format!("#{:02x}{:02x}{:02x}", r, g, b),
            r,
            g,
            b,
            source: "windows-dwm".to_string(),
        })
    }

    #[cfg(not(target_os = "windows"))]
    {
        None
    }
}

#[tauri::command]
pub async fn disable_autostart(app: AppHandle) -> Result<(), String> {
    let autostart = app.autolaunch();
    autostart
        .disable()
        .map_err(|e| format!("Failed to disable autostart: {}", e))
}
