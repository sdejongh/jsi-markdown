//! File and folder watching with debounced, coalesced change notifications.
//!
//! Each watch owns one OS watcher and one small thread. The thread receives raw notify
//! events, drops the irrelevant ones, merges what arrives within the debounce window and
//! hands the resulting path list to a sink (the Tauri event emitter in production).
//!
//! * Watching a single file watches its parent directory (non-recursively) and filters by
//!   path, so editors that replace the file on save (write temp + rename) keep working.
//! * Recursive folder watches skip `.git`, `node_modules`, `target` and similar. On Linux
//!   (inotify needs one watch per directory) the tree is registered manually so ignored
//!   directories cost nothing, and directories created later are added on the fly.

use std::collections::{BTreeSet, HashMap};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use notify::{Event, EventKind, RecursiveMode, Watcher};
use serde::Serialize;
use tauri::Emitter;

pub const DEBOUNCE: Duration = Duration::from_millis(150);
/// Directory names never watched nor reported in recursive watches.
pub const IGNORED_DIRS: &[&str] = &[".git", ".hg", ".svn", "node_modules", "target"];
/// Upper bound of directories registered manually (Linux), to stay below inotify limits.
#[cfg(target_os = "linux")]
const MAX_WATCHED_DIRS: usize = 4096;

pub type Sink = Arc<dyn Fn(Vec<String>) + Send + Sync>;

enum Msg {
    Event(notify::Result<Event>),
    Stop,
}

/// Dropping the handle stops the watch.
pub struct WatchHandle {
    tx: Sender<Msg>,
}

impl Drop for WatchHandle {
    fn drop(&mut self) {
        let _ = self.tx.send(Msg::Stop);
    }
}

#[derive(Default)]
pub struct WatcherState {
    watches: Mutex<HashMap<String, WatchHandle>>,
}

impl WatcherState {
    /// Stop every watch (dropping a handle stops its thread).
    pub fn clear(&self) {
        if let Ok(mut map) = self.watches.lock() {
            map.clear();
        }
    }
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ChangedPayload {
    watch_id: String,
    paths: Vec<String>,
}

// --- pure helpers (unit tested) ---------------------------------------------------

fn is_ignored_component(name: &std::ffi::OsStr) -> bool {
    IGNORED_DIRS.iter().any(|d| name == *d)
}

/// True for our own atomic-write temporary files.
fn is_own_temp_file(path: &Path) -> bool {
    path.file_name()
        .and_then(|n| n.to_str())
        .map(|n| n.starts_with(".jsi-md-") && n.ends_with(".tmp"))
        .unwrap_or(false)
}

/// Does `path` live inside an ignored directory, relative to the watch root?
pub fn is_ignored(path: &Path, root: &Path) -> bool {
    let rel = path.strip_prefix(root).unwrap_or(path);
    rel.components().any(|c| is_ignored_component(c.as_os_str()))
}

/// Paths of an event that should be reported.
pub fn relevant_paths(event: &Event, root: &Path, only_file: Option<&Path>) -> Vec<PathBuf> {
    if matches!(event.kind, EventKind::Access(_)) {
        return Vec::new();
    }
    event
        .paths
        .iter()
        .filter(|p| match only_file {
            Some(file) => p.as_path() == file,
            None => !is_ignored(p, root) && !is_own_temp_file(p),
        })
        .cloned()
        .collect()
}

#[cfg(target_os = "linux")]
fn add_tree<W: Watcher>(watcher: &mut W, dir: &Path, count: &mut usize) {
    if *count >= MAX_WATCHED_DIRS {
        return;
    }
    if watcher.watch(dir, RecursiveMode::NonRecursive).is_err() {
        return;
    }
    *count += 1;
    let Ok(read) = std::fs::read_dir(dir) else { return };
    for entry in read.flatten() {
        // `file_type` does not follow symlinks: no cycles through linked folders.
        if entry.file_type().map(|t| t.is_dir()).unwrap_or(false) && !is_ignored_component(&entry.file_name()) {
            add_tree(watcher, &entry.path(), count);
        }
    }
}

// --- watcher ------------------------------------------------------------------------

/// Start watching `path`. `sink` receives batches of changed paths.
pub fn spawn_watch(path: &Path, recursive: bool, debounce: Duration, sink: Sink) -> Result<WatchHandle, String> {
    let meta = std::fs::metadata(path).map_err(|e| format!("Cannot watch \"{}\": {e}", path.display()))?;
    let (root, only_file, mode): (PathBuf, Option<PathBuf>, RecursiveMode) = if meta.is_file() {
        let parent = path.parent().filter(|p| !p.as_os_str().is_empty()).unwrap_or_else(|| Path::new("."));
        (parent.to_path_buf(), Some(path.to_path_buf()), RecursiveMode::NonRecursive)
    } else if recursive {
        (path.to_path_buf(), None, RecursiveMode::Recursive)
    } else {
        (path.to_path_buf(), None, RecursiveMode::NonRecursive)
    };

    let (tx, rx) = mpsc::channel::<Msg>();
    let event_tx = tx.clone();
    let mut watcher = notify::recommended_watcher(move |res| {
        let _ = event_tx.send(Msg::Event(res));
    })
    .map_err(|e| format!("Cannot start the file watcher: {e}"))?;

    // Register the watches (manually on Linux for recursive folder watches).
    let manual_tree = cfg!(target_os = "linux") && matches!(mode, RecursiveMode::Recursive);
    if manual_tree {
        #[cfg(target_os = "linux")]
        {
            let mut count = 0;
            add_tree(&mut watcher, &root, &mut count);
            if count == 0 {
                return Err(format!("Cannot watch \"{}\" (is the watch limit reached?)", root.display()));
            }
        }
    } else {
        watcher.watch(&root, mode).map_err(|e| format!("Cannot watch \"{}\": {e}", root.display()))?;
    }

    let thread_root = root.clone();
    std::thread::Builder::new()
        .name("jsi-fs-watch".into())
        .spawn(move || run(rx, watcher, thread_root, only_file, manual_tree, debounce, sink))
        .map_err(|e| format!("Cannot start the file watcher thread: {e}"))?;

    Ok(WatchHandle { tx })
}

fn run<W: Watcher>(
    rx: mpsc::Receiver<Msg>,
    mut watcher: W,
    root: PathBuf,
    only_file: Option<PathBuf>,
    manual_tree: bool,
    debounce: Duration,
    sink: Sink,
) {
    #[cfg(not(target_os = "linux"))]
    let _ = (&mut watcher, manual_tree);
    #[cfg(target_os = "linux")]
    let mut dir_count = 0usize;

    let mut pending: BTreeSet<PathBuf> = BTreeSet::new();
    let mut handle = |res: notify::Result<Event>, pending: &mut BTreeSet<PathBuf>| {
        let Ok(event) = res else { return };
        #[cfg(target_os = "linux")]
        if manual_tree && matches!(event.kind, EventKind::Create(_)) {
            for p in &event.paths {
                if p.is_dir() && !is_ignored(p, &root) {
                    add_tree(&mut watcher, p, &mut dir_count);
                }
            }
        }
        pending.extend(relevant_paths(&event, &root, only_file.as_deref()));
    };

    'outer: while let Ok(Msg::Event(res)) = rx.recv() {
        handle(res, &mut pending);
        if pending.is_empty() {
            continue;
        }
        let deadline = Instant::now() + debounce;
        loop {
            let remaining = deadline.saturating_duration_since(Instant::now());
            match rx.recv_timeout(remaining) {
                Ok(Msg::Event(res)) => handle(res, &mut pending),
                Ok(Msg::Stop) | Err(mpsc::RecvTimeoutError::Disconnected) => break 'outer,
                Err(mpsc::RecvTimeoutError::Timeout) => break,
            }
        }
        let paths: Vec<String> = std::mem::take(&mut pending).iter().map(|p| crate::fs::path_string(p)).collect();
        if !paths.is_empty() {
            sink(paths);
        }
    }
}

// --- commands --------------------------------------------------------------------------

#[tauri::command]
pub async fn fs_watch(
    app: tauri::AppHandle,
    state: tauri::State<'_, WatcherState>,
    watch_id: String,
    path: String,
    recursive: bool,
) -> Result<(), String> {
    let id = watch_id.clone();
    let sink: Sink = Arc::new(move |paths| {
        let _ = app.emit("fs://changed", ChangedPayload { watch_id: id.clone(), paths });
    });
    let p = PathBuf::from(path);
    let handle = crate::fs::blocking(move || spawn_watch(&p, recursive, DEBOUNCE, sink)).await?;
    let mut map = state.watches.lock().map_err(|_| "Watcher state poisoned".to_string())?;
    map.insert(watch_id, handle); // replacing an entry drops (stops) the previous watch
    Ok(())
}

#[tauri::command]
pub async fn fs_unwatch(state: tauri::State<'_, WatcherState>, watch_id: String) -> Result<(), String> {
    let mut map = state.watches.lock().map_err(|_| "Watcher state poisoned".to_string())?;
    map.remove(&watch_id);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use notify::event::{AccessKind, CreateKind, ModifyKind};
    use std::sync::mpsc::channel;

    fn ev(kind: EventKind, paths: &[&str]) -> Event {
        let mut e = Event::new(kind);
        for p in paths {
            e = e.add_path(PathBuf::from(p));
        }
        e
    }

    #[test]
    fn ignored_directories_are_detected_relative_to_root() {
        let root = Path::new("/w");
        assert!(is_ignored(Path::new("/w/.git/HEAD"), root));
        assert!(is_ignored(Path::new("/w/a/node_modules/x/y.md"), root));
        assert!(is_ignored(Path::new("/w/target/debug"), root));
        assert!(!is_ignored(Path::new("/w/docs/a.md"), root));
        // A root that itself lives under an ignored name is still watchable.
        assert!(!is_ignored(Path::new("/target/w/a.md"), Path::new("/target/w")));
    }

    #[test]
    fn relevant_paths_filters_access_ignored_and_other_files() {
        let root = Path::new("/w");
        let access = ev(EventKind::Access(AccessKind::Any), &["/w/a.md"]);
        assert!(relevant_paths(&access, root, None).is_empty());
        let modify = ev(EventKind::Modify(ModifyKind::Any), &["/w/a.md", "/w/.git/index", "/w/.jsi-md-x.tmp"]);
        assert_eq!(relevant_paths(&modify, root, None), vec![PathBuf::from("/w/a.md")]);
        let only = Path::new("/w/a.md");
        let other = ev(EventKind::Create(CreateKind::File), &["/w/b.md", "/w/a.md"]);
        assert_eq!(relevant_paths(&other, root, Some(only)), vec![PathBuf::from("/w/a.md")]);
    }

    fn wait(rx: &std::sync::mpsc::Receiver<Vec<String>>) -> Option<Vec<String>> {
        rx.recv_timeout(Duration::from_secs(5)).ok()
    }

    #[test]
    fn folder_watch_coalesces_a_burst_into_one_batch() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        let (tx, rx) = channel();
        let sink: Sink = Arc::new(move |p| {
            let _ = tx.send(p);
        });
        let _handle = spawn_watch(&root, true, Duration::from_millis(200), sink).unwrap();
        std::thread::sleep(Duration::from_millis(100));
        for i in 0..5 {
            std::fs::write(root.join(format!("f{i}.md")), "x").unwrap();
        }
        std::fs::create_dir_all(root.join("node_modules/pkg")).unwrap();
        std::fs::write(root.join("node_modules/pkg/ignored.md"), "x").unwrap();
        let batch = wait(&rx).expect("expected a change batch");
        assert!(batch.iter().any(|p| p.ends_with("f0.md")));
        assert!(batch.iter().all(|p| !p.contains("node_modules")));
        // Each path appears once (coalesced).
        let unique: BTreeSet<_> = batch.iter().collect();
        assert_eq!(unique.len(), batch.len());
    }

    #[test]
    fn file_watch_survives_replace_on_save() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        let file = root.join("doc.md");
        std::fs::write(&file, "v1").unwrap();
        let (tx, rx) = channel();
        let sink: Sink = Arc::new(move |p| {
            let _ = tx.send(p);
        });
        let _handle = spawn_watch(&file, false, Duration::from_millis(100), sink).unwrap();
        std::thread::sleep(Duration::from_millis(100));
        for version in ["v2", "v3"] {
            crate::fs::write_atomic(&file, version.as_bytes()).unwrap();
            let batch = wait(&rx).expect("expected a change batch after atomic replace");
            assert_eq!(batch, vec![crate::fs::path_string(&file)]);
            std::thread::sleep(Duration::from_millis(100));
        }
        // Other files in the same folder are not reported.
        std::fs::write(root.join("other.md"), "x").unwrap();
        assert!(rx.recv_timeout(Duration::from_millis(500)).is_err());
    }

    #[test]
    fn dropping_the_handle_stops_notifications() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        let (tx, rx) = channel();
        let sink: Sink = Arc::new(move |p| {
            let _ = tx.send(p);
        });
        let handle = spawn_watch(&root, true, Duration::from_millis(50), sink).unwrap();
        drop(handle);
        std::thread::sleep(Duration::from_millis(200));
        std::fs::write(root.join("a.md"), "x").unwrap();
        assert!(rx.recv_timeout(Duration::from_millis(500)).is_err());
    }

    #[test]
    fn watching_a_missing_path_fails() {
        let sink: Sink = Arc::new(|_| {});
        assert!(spawn_watch(Path::new("/definitely/not/here"), true, DEBOUNCE, sink).is_err());
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn new_directories_are_picked_up_on_linux() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        let (tx, rx) = channel();
        let sink: Sink = Arc::new(move |p| {
            let _ = tx.send(p);
        });
        let _handle = spawn_watch(&root, true, Duration::from_millis(100), sink).unwrap();
        std::thread::sleep(Duration::from_millis(100));
        std::fs::create_dir(root.join("sub")).unwrap();
        let _ = wait(&rx);
        std::thread::sleep(Duration::from_millis(200));
        std::fs::write(root.join("sub/n.md"), "x").unwrap();
        let batch = wait(&rx).expect("file in new directory should be reported");
        assert!(batch.iter().any(|p| p.ends_with("n.md")));
    }
}
