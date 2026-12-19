//! Persistent settings storage and the portable-mode path logic.
//!
//! The frontend owns the settings schema: the backend stores one opaque JSON string.
//! Location: the OS config directory of the app, or, in portable mode, a folder next to
//! the executable. Portable mode is enabled by a file named `portable` or
//! `jsi-markdown.portable` next to the executable (next to the `.AppImage` file for
//! AppImages, next to the `.app` bundle on macOS).

use std::ffi::OsStr;
use std::path::{Path, PathBuf};

use tauri::Manager;

pub const PORTABLE_MARKERS: &[&str] = &["portable", "jsi-markdown.portable"];
pub const PORTABLE_DATA_DIR: &str = "jsi-markdown-data";
pub const SETTINGS_FILE: &str = "settings.json";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StorageLocation {
    /// Directory that holds `settings.json`.
    pub dir: PathBuf,
    pub portable: bool,
}

impl StorageLocation {
    pub fn settings_file(&self) -> PathBuf {
        self.dir.join(SETTINGS_FILE)
    }
}

/// Directory "next to the executable": the AppImage file's folder when running from an
/// AppImage, the folder containing the `.app` bundle on macOS, else the executable folder.
pub fn portable_base_dir(exe: Option<&Path>, appimage: Option<&OsStr>) -> Option<PathBuf> {
    if let Some(image) = appimage.filter(|v| !v.is_empty()) {
        if let Some(parent) = Path::new(image).parent().filter(|p| !p.as_os_str().is_empty()) {
            return Some(parent.to_path_buf());
        }
    }
    let exe = exe?;
    for ancestor in exe.ancestors().skip(1) {
        if ancestor.extension().is_some_and(|e| e == "app") {
            return ancestor.parent().map(Path::to_path_buf);
        }
    }
    exe.parent().map(Path::to_path_buf)
}

/// Pure decision function; `marker_exists` abstracts the file system for tests.
pub fn resolve_storage(
    config_dir: &Path,
    exe: Option<&Path>,
    appimage: Option<&OsStr>,
    marker_exists: impl Fn(&Path) -> bool,
) -> StorageLocation {
    if let Some(base) = portable_base_dir(exe, appimage) {
        if PORTABLE_MARKERS.iter().any(|m| marker_exists(&base.join(m))) {
            return StorageLocation { dir: base.join(PORTABLE_DATA_DIR), portable: true };
        }
    }
    StorageLocation { dir: config_dir.to_path_buf(), portable: false }
}

/// Resolve the storage location of the running application.
pub fn storage_location(app: &tauri::AppHandle) -> Result<StorageLocation, String> {
    let config_dir = app.path().app_config_dir().map_err(|e| format!("Cannot find the config folder: {e}"))?;
    let exe = std::env::current_exe().ok();
    let appimage = std::env::var_os("APPIMAGE");
    Ok(resolve_storage(&config_dir, exe.as_deref(), appimage.as_deref(), |p| p.is_file()))
}

pub fn load_from(location: &StorageLocation) -> Result<Option<String>, String> {
    let file = location.settings_file();
    match std::fs::read_to_string(&file) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Cannot read the settings file \"{}\": {e}", file.display())),
    }
}

pub fn save_to(location: &StorageLocation, json: &str) -> Result<(), String> {
    serde_json::from_str::<serde::de::IgnoredAny>(json).map_err(|e| format!("Refusing to save invalid settings JSON: {e}"))?;
    crate::fs::write_atomic(&location.settings_file(), json.as_bytes())
}

#[tauri::command]
pub async fn settings_load(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let location = storage_location(&app)?;
    crate::fs::blocking(move || load_from(&location)).await
}

#[tauri::command]
pub async fn settings_save(app: tauri::AppHandle, json: String) -> Result<(), String> {
    let location = storage_location(&app)?;
    crate::fs::blocking(move || save_to(&location, &json)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn none(_: &Path) -> bool {
        false
    }

    #[test]
    fn normal_mode_uses_the_config_dir() {
        let cfg = Path::new("/home/u/.config/com.jsi.markdown");
        let loc = resolve_storage(cfg, Some(Path::new("/usr/bin/jsi-markdown")), None, none);
        assert_eq!(loc, StorageLocation { dir: cfg.to_path_buf(), portable: false });
        assert_eq!(loc.settings_file(), cfg.join("settings.json"));
    }

    #[test]
    fn linux_portable_marker_next_to_the_executable() {
        let cfg = Path::new("/cfg");
        for marker in PORTABLE_MARKERS {
            let wanted = PathBuf::from("/opt/jsi").join(marker);
            let loc = resolve_storage(cfg, Some(Path::new("/opt/jsi/jsi-markdown")), None, |p| p == wanted);
            assert!(loc.portable, "{marker}");
            assert_eq!(loc.dir, PathBuf::from("/opt/jsi").join(PORTABLE_DATA_DIR));
        }
    }

    #[test]
    fn appimage_uses_the_folder_of_the_appimage_file() {
        let wanted = PathBuf::from("/home/u/Apps/portable");
        let loc = resolve_storage(
            Path::new("/cfg"),
            Some(Path::new("/tmp/.mount_jsiXYZ/usr/bin/jsi-markdown")),
            Some(OsStr::new("/home/u/Apps/JSI.AppImage")),
            |p| p == wanted,
        );
        assert!(loc.portable);
        assert_eq!(loc.dir, PathBuf::from("/home/u/Apps").join(PORTABLE_DATA_DIR));
        // A marker beside the (temporary) mounted executable must not count.
        let mounted = PathBuf::from("/tmp/.mount_jsiXYZ/usr/bin/portable");
        let loc = resolve_storage(
            Path::new("/cfg"),
            Some(Path::new("/tmp/.mount_jsiXYZ/usr/bin/jsi-markdown")),
            Some(OsStr::new("/home/u/Apps/JSI.AppImage")),
            |p| p == mounted,
        );
        assert!(!loc.portable);
    }

    #[test]
    fn windows_style_paths() {
        // Path semantics differ per host OS, so build the paths with the host's separator.
        let base: PathBuf = ["C:", "Tools", "JSI"].iter().collect();
        let exe = base.join("JSI Markdown.exe");
        let marker = base.join("portable");
        let loc = resolve_storage(Path::new("cfg"), Some(&exe), None, |p| p == marker);
        assert!(loc.portable);
        assert_eq!(loc.dir, base.join(PORTABLE_DATA_DIR));
    }

    #[test]
    fn macos_bundle_uses_the_folder_containing_the_app() {
        let exe = Path::new("/Volumes/USB/JSI Markdown.app/Contents/MacOS/jsi-markdown");
        assert_eq!(portable_base_dir(Some(exe), None), Some(PathBuf::from("/Volumes/USB")));
        let wanted = PathBuf::from("/Volumes/USB/jsi-markdown.portable");
        let loc = resolve_storage(Path::new("/cfg"), Some(exe), None, |p| p == wanted);
        assert!(loc.portable);
    }

    #[test]
    fn missing_executable_falls_back_to_normal_mode() {
        let loc = resolve_storage(Path::new("/cfg"), None, None, |_| true);
        assert!(!loc.portable);
        // Empty APPIMAGE is ignored.
        assert_eq!(portable_base_dir(Some(Path::new("/a/b")), Some(OsStr::new(""))), Some(PathBuf::from("/a")));
    }

    #[test]
    fn save_and_load_round_trip() {
        let dir = tempfile::tempdir().unwrap();
        let loc = StorageLocation { dir: dir.path().join("nested/cfg"), portable: false };
        assert_eq!(load_from(&loc).unwrap(), None);
        save_to(&loc, r#"{"theme":"dark"}"#).unwrap();
        assert_eq!(load_from(&loc).unwrap().as_deref(), Some(r#"{"theme":"dark"}"#));
        assert!(save_to(&loc, "{not json").is_err());
        assert_eq!(load_from(&loc).unwrap().as_deref(), Some(r#"{"theme":"dark"}"#));
    }
}
