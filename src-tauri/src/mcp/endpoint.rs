//! The runtime endpoint file (`mcp-endpoint.json`): written by the app while
//! the MCP server runs, read by `--mcp-stdio` bridge processes to find the
//! URL and token. It lives in the settings folder (so portable mode works)
//! and is readable by the owner only.

use std::io::Write;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

pub const ENDPOINT_FILE: &str = "mcp-endpoint.json";
/// Must equal `identifier` in `tauri.conf.json` (checked by a test): Tauri's
/// `app_config_dir()` is `dirs::config_dir()/<identifier>`.
pub const APP_IDENTIFIER: &str = "com.jsi.markdown";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EndpointInfo {
    pub url: String,
    pub port: u16,
    pub token: String,
    pub pid: u32,
}

pub fn file_in(dir: &Path) -> PathBuf {
    dir.join(ENDPOINT_FILE)
}

/// Storage folder of the application, resolved without a Tauri app handle
/// (same rules as `settings::storage_location`, including portable mode).
pub fn standalone_storage_dir() -> Result<PathBuf, String> {
    let config = dirs::config_dir().ok_or("Cannot find the user configuration folder")?.join(APP_IDENTIFIER);
    let exe = std::env::current_exe().ok();
    let appimage = std::env::var_os("APPIMAGE");
    Ok(crate::settings::resolve_storage(&config, exe.as_deref(), appimage.as_deref(), |p| p.is_file()).dir)
}

/// Write the file atomically, created with owner-only permissions on Unix.
pub fn write(dir: &Path, info: &EndpointInfo) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|e| format!("Cannot create \"{}\": {e}", dir.display()))?;
    let target = file_in(dir);
    let temp = dir.join(format!("{ENDPOINT_FILE}.{}.tmp", std::process::id()));
    let _ = std::fs::remove_file(&temp);
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let json = serde_json::to_vec_pretty(info).map_err(|e| e.to_string())?;
    let result = options
        .open(&temp)
        .and_then(|mut file| {
            file.write_all(&json)?;
            file.sync_all()
        })
        .and_then(|_| std::fs::rename(&temp, &target));
    if let Err(e) = result {
        let _ = std::fs::remove_file(&temp);
        return Err(format!("Cannot write \"{}\": {e}", target.display()));
    }
    Ok(())
}

pub fn read(dir: &Path) -> Result<Option<EndpointInfo>, String> {
    let file = file_in(dir);
    match std::fs::read_to_string(&file) {
        Ok(text) => serde_json::from_str(&text)
            .map(Some)
            .map_err(|e| format!("Invalid endpoint file \"{}\": {e}", file.display())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Cannot read \"{}\": {e}", file.display())),
    }
}

/// Remove the file if it still belongs to this process.
pub fn remove(dir: &Path) {
    if let Ok(Some(info)) = read(dir) {
        if info.pid != std::process::id() {
            return;
        }
    }
    let _ = std::fs::remove_file(file_in(dir));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn identifier_matches_tauri_conf() {
        let conf: serde_json::Value = serde_json::from_str(include_str!("../../tauri.conf.json")).unwrap();
        assert_eq!(conf["identifier"], APP_IDENTIFIER);
    }

    #[test]
    fn round_trip_with_private_permissions() {
        let dir = tempfile::tempdir().unwrap();
        let nested = dir.path().join("a/b");
        assert_eq!(read(&nested).unwrap(), None);
        let info = EndpointInfo { url: "http://127.0.0.1:7723/mcp".into(), port: 7723, token: "t".repeat(64), pid: std::process::id() };
        write(&nested, &info).unwrap();
        assert_eq!(read(&nested).unwrap(), Some(info.clone()));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(file_in(&nested)).unwrap().permissions().mode();
            assert_eq!(mode & 0o777, 0o600);
        }
        // Overwrite, then remove.
        write(&nested, &EndpointInfo { port: 9000, ..info.clone() }).unwrap();
        assert_eq!(read(&nested).unwrap().unwrap().port, 9000);
        remove(&nested);
        assert_eq!(read(&nested).unwrap(), None);
    }

    #[test]
    fn foreign_files_are_left_alone() {
        let dir = tempfile::tempdir().unwrap();
        let info = EndpointInfo { url: String::new(), port: 1, token: String::new(), pid: std::process::id().wrapping_add(1) };
        write(dir.path(), &info).unwrap();
        remove(dir.path());
        assert!(read(dir.path()).unwrap().is_some());
    }
}
