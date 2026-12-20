//! Crash-recovery backups: one opaque JSON file per backup.
//!
//! The frontend owns the schema. Layout: `<storage dir>/backups/<id>.json`, where the storage
//! directory is the one of the settings (so portable mode is covered automatically).

use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;

pub const BACKUP_DIR: &str = "backups";
const EXTENSION: &str = ".json";
const MAX_ID_LEN: usize = 64;
/// Prefix/suffix of the temporary files created by `fs::write_atomic`.
const TMP_PREFIX: &str = ".jsi-md-";
const TMP_SUFFIX: &str = ".tmp";

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct BackupEntry {
    pub id: String,
    pub json: String,
}

/// An id becomes a file name, so this check is what keeps it from being a path.
pub fn validate_id(id: &str) -> Result<(), String> {
    let len = id.chars().count();
    if len == 0 || len > MAX_ID_LEN {
        return Err(format!("Invalid backup id: it must be 1 to {MAX_ID_LEN} characters long"));
    }
    if !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') {
        return Err("Invalid backup id: only letters, digits, '_' and '-' are allowed".into());
    }
    Ok(())
}

fn file_for(dir: &Path, id: &str) -> Result<PathBuf, String> {
    validate_id(id)?;
    Ok(dir.join(format!("{id}{EXTENSION}")))
}

/// The backup id of a file name, if it is exactly `<valid id>.json`.
fn id_of(name: &str) -> Option<&str> {
    let id = name.strip_suffix(EXTENSION)?;
    validate_id(id).ok().map(|_| id)
}

fn is_temp_name(name: &str) -> bool {
    name.starts_with(TMP_PREFIX) && name.ends_with(TMP_SUFFIX)
}

pub fn list_in(dir: &Path) -> Result<Vec<BackupEntry>, String> {
    let iter = match fs::read_dir(dir) {
        Ok(iter) => iter,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(format!("Cannot list the backups \"{}\": {e}", dir.display())),
    };
    let mut entries: Vec<BackupEntry> = iter
        .filter_map(|entry| entry.ok())
        .filter_map(|entry| {
            let name = entry.file_name();
            let id = id_of(name.to_str()?)?.to_string();
            if !entry.file_type().ok()?.is_file() {
                return None;
            }
            let json = fs::read_to_string(entry.path()).ok()?;
            Some(BackupEntry { id, json })
        })
        .collect();
    entries.sort_by(|a, b| a.id.cmp(&b.id));
    Ok(entries)
}

pub fn write_in(dir: &Path, id: &str, json: &str) -> Result<(), String> {
    let file = file_for(dir, id)?;
    serde_json::from_str::<serde::de::IgnoredAny>(json).map_err(|e| format!("Refusing to save an invalid backup: {e}"))?;
    fs::create_dir_all(dir).map_err(|e| format!("Cannot create the backup folder \"{}\": {e}", dir.display()))?;
    crate::fs::write_atomic(&file, json.as_bytes())
}

pub fn remove_in(dir: &Path, id: &str) -> Result<(), String> {
    let file = file_for(dir, id)?;
    match fs::remove_file(&file) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("Cannot delete the backup \"{}\": {e}", file.display())),
    }
}

pub fn clear_in(dir: &Path) -> Result<(), String> {
    let iter = match fs::read_dir(dir) {
        Ok(iter) => iter,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(format!("Cannot list the backups \"{}\": {e}", dir.display())),
    };
    let mut first_error: Option<String> = None;
    for entry in iter.filter_map(|entry| entry.ok()) {
        let name = entry.file_name();
        let Some(name) = name.to_str() else { continue };
        if id_of(name).is_none() && !is_temp_name(name) {
            continue;
        }
        if !entry.file_type().is_ok_and(|t| t.is_file()) {
            continue;
        }
        match fs::remove_file(entry.path()) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => {
                first_error.get_or_insert(format!("Cannot delete the backup \"{}\": {e}", entry.path().display()));
            }
        }
    }
    first_error.map_or(Ok(()), Err)
}

fn backup_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(crate::settings::storage_location(app)?.dir.join(BACKUP_DIR))
}

#[tauri::command]
pub async fn backup_list(app: tauri::AppHandle) -> Result<Vec<BackupEntry>, String> {
    let dir = backup_dir(&app)?;
    crate::fs::blocking(move || list_in(&dir)).await
}

#[tauri::command]
pub async fn backup_write(app: tauri::AppHandle, id: String, json: String) -> Result<(), String> {
    validate_id(&id)?;
    let dir = backup_dir(&app)?;
    crate::fs::blocking(move || write_in(&dir, &id, &json)).await
}

#[tauri::command]
pub async fn backup_remove(app: tauri::AppHandle, id: String) -> Result<(), String> {
    validate_id(&id)?;
    let dir = backup_dir(&app)?;
    crate::fs::blocking(move || remove_in(&dir, &id)).await
}

#[tauri::command]
pub async fn backup_clear(app: tauri::AppHandle) -> Result<(), String> {
    let dir = backup_dir(&app)?;
    crate::fs::blocking(move || clear_in(&dir)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ids(entries: &[BackupEntry]) -> Vec<&str> {
        entries.iter().map(|e| e.id.as_str()).collect()
    }

    #[test]
    fn write_then_list_round_trip() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("backups");
        write_in(&dir, "doc_1", r#"{"text":"héllo"}"#).unwrap();
        write_in(&dir, "doc-2", r#"{"text":"b"}"#).unwrap();
        let list = list_in(&dir).unwrap();
        assert_eq!(ids(&list), vec!["doc-2", "doc_1"]);
        assert_eq!(list[1].json, r#"{"text":"héllo"}"#);
        assert!(dir.join("doc_1.json").is_file());
    }

    #[test]
    fn write_overwrites_and_leaves_no_temp_file() {
        let tmp = tempfile::tempdir().unwrap();
        write_in(tmp.path(), "a", r#"{"v":1}"#).unwrap();
        write_in(tmp.path(), "a", r#"{"v":2}"#).unwrap();
        let list = list_in(tmp.path()).unwrap();
        assert_eq!(list, vec![BackupEntry { id: "a".into(), json: r#"{"v":2}"#.into() }]);
        assert_eq!(fs::read_dir(tmp.path()).unwrap().count(), 1);
    }

    #[test]
    fn write_refuses_invalid_json() {
        let tmp = tempfile::tempdir().unwrap();
        assert!(write_in(tmp.path(), "a", "{nope").is_err());
        assert!(list_in(tmp.path()).unwrap().is_empty());
    }

    #[test]
    fn remove_deletes_and_tolerates_absent_ids() {
        let tmp = tempfile::tempdir().unwrap();
        write_in(tmp.path(), "a", "{}").unwrap();
        remove_in(tmp.path(), "a").unwrap();
        assert!(list_in(tmp.path()).unwrap().is_empty());
        remove_in(tmp.path(), "a").unwrap();
        remove_in(&tmp.path().join("missing-dir"), "a").unwrap();
    }

    #[test]
    fn clear_removes_backups_and_leftover_temp_files_only() {
        let tmp = tempfile::tempdir().unwrap();
        let d = tmp.path();
        write_in(d, "a", "{}").unwrap();
        write_in(d, "b", "{}").unwrap();
        fs::write(d.join(".jsi-md-XYZ123.tmp"), "partial").unwrap();
        fs::write(d.join("notes.txt"), "keep").unwrap();
        fs::create_dir(d.join("sub.json")).unwrap();
        clear_in(d).unwrap();
        let mut left: Vec<String> = fs::read_dir(d).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
        left.sort();
        assert_eq!(left, vec!["notes.txt", "sub.json"]);
        clear_in(&d.join("missing-dir")).unwrap();
    }

    #[test]
    fn id_validation() {
        for ok in ["a", "A-z_9", &"x".repeat(64)] {
            assert!(validate_id(ok).is_ok(), "{ok}");
        }
        for bad in ["", &"x".repeat(65), "../x", "a/b", "a\\b", "a.b", "a b", "é", "a\0b"] {
            assert!(validate_id(bad).is_err(), "{bad:?}");
        }
        let tmp = tempfile::tempdir().unwrap();
        assert!(write_in(tmp.path(), "../x", "{}").is_err());
        assert!(remove_in(tmp.path(), "a/b").is_err());
        assert!(!tmp.path().parent().unwrap().join("x.json").exists());
    }

    #[test]
    fn list_skips_foreign_entries_and_missing_directories() {
        let tmp = tempfile::tempdir().unwrap();
        let d = tmp.path();
        write_in(d, "good", "{}").unwrap();
        fs::write(d.join(".jsi-md-ABC.tmp"), "{}").unwrap();
        fs::write(d.join("notes.txt"), "x").unwrap();
        fs::write(d.join("bad.name.json"), "{}").unwrap();
        fs::write(d.join("binary.json"), [0xFF, 0xFE, 0xFD]).unwrap();
        fs::create_dir(d.join("dir.json")).unwrap();
        assert_eq!(ids(&list_in(d).unwrap()), vec!["good"]);
        assert!(list_in(&d.join("nope")).unwrap().is_empty());
    }
}
