//! File system commands: text/binary I/O, directory listing, stat, rename, remove.
//!
//! All blocking work runs on the blocking thread pool. Errors are plain strings.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use percent_encoding::percent_decode_str;
use serde::Serialize;

/// Text files larger than this are refused instead of being loaded in the editor.
pub const MAX_TEXT_BYTES: u64 = 50 * 1024 * 1024;
/// Binary reads are capped as well so the IPC layer cannot be asked for gigabytes.
pub const MAX_BINARY_BYTES: u64 = 512 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DirEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FileStat {
    pub exists: bool,
    pub is_dir: bool,
    pub is_file: bool,
    pub size: u64,
    pub modified_ms: u64,
}

pub fn path_string(path: &Path) -> String {
    path.to_string_lossy().into_owned()
}

fn io_err(action: &str, path: &Path, err: std::io::Error) -> String {
    format!("Cannot {action} \"{}\": {err}", path.display())
}

/// Run blocking work off the async runtime threads.
pub async fn blocking<T, F>(work: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| format!("Background task failed: {e}"))?
}

// --- pure implementations (unit tested) --------------------------------------

pub fn read_text(path: &Path) -> Result<String, String> {
    let meta = fs::metadata(path).map_err(|e| io_err("read", path, e))?;
    if meta.is_dir() {
        return Err(format!("\"{}\" is a folder, not a file", path.display()));
    }
    if meta.len() > MAX_TEXT_BYTES {
        return Err(format!(
            "\"{}\" is too large to edit ({} MB, the limit is {} MB)",
            path.display(),
            meta.len() / (1024 * 1024),
            MAX_TEXT_BYTES / (1024 * 1024)
        ));
    }
    let bytes = fs::read(path).map_err(|e| io_err("read", path, e))?;
    decode_text(bytes, path)
}

pub fn decode_text(mut bytes: Vec<u8>, path: &Path) -> Result<String, String> {
    if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        bytes.drain(..3);
    }
    if bytes.iter().take(8192).any(|&b| b == 0) {
        return Err(format!("\"{}\" looks like a binary file, not text", path.display()));
    }
    String::from_utf8(bytes).map_err(|_| {
        format!("\"{}\" is not valid UTF-8 text (unsupported encoding or binary file)", path.display())
    })
}

pub fn read_binary(path: &Path) -> Result<Vec<u8>, String> {
    let meta = fs::metadata(path).map_err(|e| io_err("read", path, e))?;
    if meta.is_dir() {
        return Err(format!("\"{}\" is a folder, not a file", path.display()));
    }
    if meta.len() > MAX_BINARY_BYTES {
        return Err(format!("\"{}\" is too large to read ({} MB)", path.display(), meta.len() / (1024 * 1024)));
    }
    fs::read(path).map_err(|e| io_err("read", path, e))
}

/// Atomically replace `path` with `bytes`: the data is written to a temporary file in the
/// same directory, flushed, then renamed over the target. Existing permissions are kept and
/// missing parent directories are created. A symlink target is written through the link.
pub fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if path.as_os_str().is_empty() {
        return Err("Empty file path".into());
    }
    // Write through symlinks so the link itself is preserved.
    let target: PathBuf = match fs::symlink_metadata(path) {
        Ok(m) if m.file_type().is_symlink() => fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf()),
        _ => path.to_path_buf(),
    };
    if target.is_dir() {
        return Err(format!("\"{}\" is a folder, not a file", path.display()));
    }
    let dir = match target.parent() {
        Some(p) if !p.as_os_str().is_empty() => p.to_path_buf(),
        _ => PathBuf::from("."),
    };
    fs::create_dir_all(&dir).map_err(|e| io_err("create the folder of", path, e))?;

    let mut tmp = tempfile::Builder::new()
        .prefix(".jsi-md-")
        .suffix(".tmp")
        .tempfile_in(&dir)
        .map_err(|e| io_err("write", path, e))?;
    tmp.write_all(bytes).map_err(|e| io_err("write", path, e))?;
    tmp.as_file().sync_all().map_err(|e| io_err("write", path, e))?;

    match fs::metadata(&target) {
        Ok(meta) => {
            // Best effort: losing the original mode is not worth failing a save.
            let _ = fs::set_permissions(tmp.path(), meta.permissions());
        }
        Err(_) => {
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let _ = fs::set_permissions(tmp.path(), fs::Permissions::from_mode(0o644));
            }
        }
    }
    tmp.persist(&target).map_err(|e| io_err("write", path, e.error))?;
    Ok(())
}

/// Natural-ish ordering used by the file tree: directories first, then case-insensitive name.
pub fn read_dir(path: &Path) -> Result<Vec<DirEntry>, String> {
    let iter = fs::read_dir(path).map_err(|e| io_err("list", path, e))?;
    let mut entries: Vec<DirEntry> = iter
        .filter_map(|entry| entry.ok())
        .map(|entry| {
            let p = entry.path();
            // Follow symlinks for the directory test; broken links count as files.
            let is_dir = match entry.file_type() {
                Ok(t) if t.is_symlink() => fs::metadata(&p).map(|m| m.is_dir()).unwrap_or(false),
                Ok(t) => t.is_dir(),
                Err(_) => false,
            };
            DirEntry { name: entry.file_name().to_string_lossy().into_owned(), path: path_string(&p), is_dir }
        })
        .collect();
    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
            .then_with(|| a.name.cmp(&b.name))
    });
    Ok(entries)
}

pub fn stat(path: &Path) -> Result<FileStat, String> {
    match fs::metadata(path) {
        Ok(m) => {
            let modified_ms = m
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);
            Ok(FileStat { exists: true, is_dir: m.is_dir(), is_file: m.is_file(), size: m.len(), modified_ms })
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            Ok(FileStat { exists: false, is_dir: false, is_file: false, size: 0, modified_ms: 0 })
        }
        Err(e) => Err(io_err("inspect", path, e)),
    }
}

pub fn rename(from: &Path, to: &Path) -> Result<(), String> {
    if fs::symlink_metadata(from).is_err() {
        return Err(format!("\"{}\" does not exist", from.display()));
    }
    if fs::symlink_metadata(to).is_ok() {
        // Allow case-only renames on case-insensitive file systems (same file).
        let same = match (fs::canonicalize(from), fs::canonicalize(to)) {
            (Ok(a), Ok(b)) => a == b,
            _ => false,
        };
        if !same {
            return Err(format!("\"{}\" already exists", to.display()));
        }
    }
    if let Some(parent) = to.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| io_err("create the folder of", to, e))?;
        }
    }
    fs::rename(from, to).map_err(|e| io_err("rename", from, e))
}

/// Remove permanently (fallback when no trash is available).
pub fn remove_permanently(path: &Path) -> Result<(), String> {
    let meta = fs::symlink_metadata(path).map_err(|e| io_err("delete", path, e))?;
    if meta.is_dir() {
        fs::remove_dir_all(path).map_err(|e| io_err("delete", path, e))
    } else {
        fs::remove_file(path).map_err(|e| io_err("delete", path, e))
    }
}

pub fn remove(path: &Path) -> Result<(), String> {
    if fs::symlink_metadata(path).is_err() {
        return Err(format!("\"{}\" does not exist", path.display()));
    }
    match trash::delete(path) {
        Ok(()) => Ok(()),
        Err(_) => remove_permanently(path),
    }
}

/// Decode the percent-encoded `x-path` header (JS `encodeURIComponent`).
pub fn decode_path_header(value: &str) -> Result<PathBuf, String> {
    let decoded = percent_decode_str(value).decode_utf8().map_err(|_| "Invalid x-path header".to_string())?;
    if decoded.is_empty() {
        return Err("Missing x-path header".into());
    }
    Ok(PathBuf::from(decoded.into_owned()))
}

// --- commands -------------------------------------------------------------------

#[tauri::command]
pub async fn fs_read_text(path: String) -> Result<String, String> {
    blocking(move || read_text(Path::new(&path))).await
}

#[tauri::command]
pub async fn fs_write_text(path: String, content: String) -> Result<(), String> {
    blocking(move || write_atomic(Path::new(&path), content.as_bytes())).await
}

#[tauri::command]
pub async fn fs_read_binary(path: String) -> Result<tauri::ipc::Response, String> {
    let bytes = blocking(move || read_binary(Path::new(&path))).await?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub async fn fs_write_binary(request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let header = request
        .headers()
        .get("x-path")
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| "Missing x-path header".to_string())?;
    let path = decode_path_header(header)?;
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected a raw binary body".into());
    };
    let bytes = bytes.clone();
    blocking(move || write_atomic(&path, &bytes)).await
}

#[tauri::command]
pub async fn fs_read_dir(path: String) -> Result<Vec<DirEntry>, String> {
    blocking(move || read_dir(Path::new(&path))).await
}

#[tauri::command]
pub async fn fs_stat(path: String) -> Result<FileStat, String> {
    blocking(move || stat(Path::new(&path))).await
}

#[tauri::command]
pub async fn fs_create_dir(path: String) -> Result<(), String> {
    blocking(move || fs::create_dir_all(&path).map_err(|e| io_err("create the folder", Path::new(&path), e))).await
}

#[tauri::command]
pub async fn fs_rename(from: String, to: String) -> Result<(), String> {
    blocking(move || rename(Path::new(&from), Path::new(&to))).await
}

#[tauri::command]
pub async fn fs_remove(path: String) -> Result<(), String> {
    blocking(move || remove(Path::new(&path))).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp() -> tempfile::TempDir {
        tempfile::tempdir().unwrap()
    }

    #[test]
    fn text_round_trip_preserves_crlf_and_unicode() {
        let dir = tmp();
        let p = dir.path().join("a.md");
        write_atomic(&p, "# Héllo\r\nline 2 \u{1F600}\r\n".as_bytes()).unwrap();
        assert_eq!(fs::read(&p).unwrap(), "# Héllo\r\nline 2 \u{1F600}\r\n".as_bytes());
        assert_eq!(read_text(&p).unwrap(), "# Héllo\r\nline 2 \u{1F600}\r\n");
    }

    #[test]
    fn bom_is_stripped_on_read() {
        let dir = tmp();
        let p = dir.path().join("bom.md");
        fs::write(&p, b"\xEF\xBB\xBFhello").unwrap();
        assert_eq!(read_text(&p).unwrap(), "hello");
    }

    #[test]
    fn binary_and_invalid_utf8_are_rejected() {
        let dir = tmp();
        let bin = dir.path().join("b.bin");
        fs::write(&bin, [0u8, 1, 2, 3]).unwrap();
        assert!(read_text(&bin).unwrap_err().contains("binary"));
        let latin = dir.path().join("l.txt");
        fs::write(&latin, b"caf\xE9").unwrap();
        assert!(read_text(&latin).unwrap_err().contains("UTF-8"));
        assert!(read_text(dir.path()).unwrap_err().contains("folder"));
        assert!(read_text(&dir.path().join("missing")).is_err());
    }

    #[test]
    fn write_creates_parents_and_leaves_no_temp_files() {
        let dir = tmp();
        let p = dir.path().join("x/y/z.md");
        write_atomic(&p, b"one").unwrap();
        write_atomic(&p, b"two").unwrap();
        assert_eq!(fs::read_to_string(&p).unwrap(), "two");
        let leftovers: Vec<_> = fs::read_dir(p.parent().unwrap()).unwrap().collect();
        assert_eq!(leftovers.len(), 1);
    }

    #[cfg(unix)]
    #[test]
    fn write_preserves_permissions_and_symlinks() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tmp();
        let p = dir.path().join("script.sh");
        fs::write(&p, "a").unwrap();
        fs::set_permissions(&p, fs::Permissions::from_mode(0o750)).unwrap();
        write_atomic(&p, b"b").unwrap();
        assert_eq!(fs::metadata(&p).unwrap().permissions().mode() & 0o777, 0o750);

        let link = dir.path().join("link.md");
        std::os::unix::fs::symlink(&p, &link).unwrap();
        write_atomic(&link, b"c").unwrap();
        assert!(fs::symlink_metadata(&link).unwrap().file_type().is_symlink());
        assert_eq!(fs::read_to_string(&p).unwrap(), "c");

        let fresh = dir.path().join("new.md");
        write_atomic(&fresh, b"n").unwrap();
        assert_eq!(fs::metadata(&fresh).unwrap().permissions().mode() & 0o777, 0o644);
    }

    #[test]
    fn write_to_directory_fails_cleanly() {
        let dir = tmp();
        assert!(write_atomic(dir.path(), b"x").unwrap_err().contains("folder"));
    }

    #[test]
    fn read_dir_orders_folders_first_case_insensitively() {
        let dir = tmp();
        for f in ["b.md", "A.md", "c.md"] {
            fs::write(dir.path().join(f), "").unwrap();
        }
        for d in ["Zeta", "alpha"] {
            fs::create_dir(dir.path().join(d)).unwrap();
        }
        let names: Vec<_> = read_dir(dir.path()).unwrap().into_iter().map(|e| (e.name, e.is_dir)).collect();
        assert_eq!(
            names,
            vec![
                ("alpha".to_string(), true),
                ("Zeta".to_string(), true),
                ("A.md".to_string(), false),
                ("b.md".to_string(), false),
                ("c.md".to_string(), false)
            ]
        );
    }

    #[test]
    fn stat_reports_existence_and_kind() {
        let dir = tmp();
        let f = dir.path().join("f.md");
        fs::write(&f, "abc").unwrap();
        let s = stat(&f).unwrap();
        assert!(s.exists && s.is_file && !s.is_dir);
        assert_eq!(s.size, 3);
        assert!(s.modified_ms > 0);
        assert!(stat(dir.path()).unwrap().is_dir);
        let missing = stat(&dir.path().join("nope")).unwrap();
        assert!(!missing.exists);
    }

    #[test]
    fn rename_refuses_to_overwrite() {
        let dir = tmp();
        let a = dir.path().join("a.md");
        let b = dir.path().join("b.md");
        fs::write(&a, "a").unwrap();
        fs::write(&b, "b").unwrap();
        assert!(rename(&a, &b).unwrap_err().contains("already exists"));
        let c = dir.path().join("sub/c.md");
        rename(&a, &c).unwrap();
        assert!(c.exists() && !a.exists());
        assert!(rename(&a, &c).is_err());
    }

    #[test]
    fn permanent_remove_handles_files_and_folders() {
        let dir = tmp();
        let d = dir.path().join("d");
        fs::create_dir_all(d.join("inner")).unwrap();
        fs::write(d.join("inner/f"), "x").unwrap();
        remove_permanently(&d).unwrap();
        assert!(!d.exists());
        assert!(remove(&dir.path().join("ghost")).is_err());
    }

    #[test]
    fn path_header_is_percent_decoded() {
        let p = decode_path_header("%2Ftmp%2Fd%C3%A9j%C3%A0%20vu%2Fa%23b.png").unwrap();
        assert_eq!(p, PathBuf::from("/tmp/déjà vu/a#b.png"));
        assert!(decode_path_header("").is_err());
        assert!(decode_path_header("%FF").is_err());
    }
}
