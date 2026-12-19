//! Application-level glue: `app_info`, command-line paths, single instance, "open files".

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;
use tauri::{Emitter, Manager};

pub const OPEN_PATHS_EVENT: &str = "app://open-paths";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub version: String,
    pub platform: &'static str,
    pub portable: bool,
    pub initial_paths: Vec<String>,
    /// Version of the Tauri framework the app is built with.
    pub tauri_version: &'static str,
    /// Version of the system webview that renders the interface, when it can be read.
    pub webview_version: Option<String>,
}

/// Paths received before the frontend asked for them (command line, or a macOS "open file"
/// event during launch). `app_info` drains them; afterwards paths are emitted as events.
#[derive(Default)]
pub struct StartupPaths {
    inner: Mutex<StartupInner>,
}

#[derive(Default)]
struct StartupInner {
    frontend_ready: bool,
    pending: Vec<String>,
}

impl StartupPaths {
    pub fn with_initial(paths: Vec<String>) -> Self {
        Self { inner: Mutex::new(StartupInner { frontend_ready: false, pending: paths }) }
    }

    /// Drain pending paths and mark the frontend as ready to receive events.
    fn take(&self) -> Vec<String> {
        match self.inner.lock() {
            Ok(mut g) => {
                g.frontend_ready = true;
                std::mem::take(&mut g.pending)
            }
            Err(_) => Vec::new(),
        }
    }

    /// Either queue the paths (frontend not ready yet) or return them for emission.
    fn queue_or_emit(&self, paths: Vec<String>) -> Option<Vec<String>> {
        let mut g = self.inner.lock().ok()?;
        if g.frontend_ready {
            Some(paths)
        } else {
            g.pending.extend(paths);
            None
        }
    }
}

pub fn platform_name() -> &'static str {
    if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else {
        "linux"
    }
}

/// Turn command-line arguments (without argv[0]) into existing absolute paths.
/// Flags (`-x`, `--mcp-stdio`, ...) are ignored; everything after `--` is a path.
/// `file://` URLs are accepted. Relative paths are resolved against `cwd`.
pub fn paths_from_args<I, S>(args: I, cwd: Option<&Path>) -> Vec<String>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    let mut out: Vec<String> = Vec::new();
    let mut only_paths = false;
    for arg in args {
        let arg = arg.as_ref();
        if !only_paths {
            if arg == "--" {
                only_paths = true;
                continue;
            }
            if arg.starts_with('-') {
                continue;
            }
        }
        if arg.is_empty() {
            continue;
        }
        let raw: PathBuf = match arg.strip_prefix("file://") {
            Some(rest) => {
                let decoded = percent_encoding::percent_decode_str(rest).decode_utf8_lossy().into_owned();
                // `file:///C:/x` -> `/C:/x`: drop the leading slash before a drive letter.
                let b = decoded.as_bytes();
                if cfg!(windows) && b.len() > 2 && b[0] == b'/' && b[2] == b':' {
                    PathBuf::from(&decoded[1..])
                } else {
                    PathBuf::from(decoded)
                }
            }
            None => PathBuf::from(arg),
        };
        let joined = match cwd {
            Some(dir) if raw.is_relative() => dir.join(&raw),
            _ => raw,
        };
        if !joined.exists() {
            continue;
        }
        let abs = std::path::absolute(&joined).unwrap_or(joined);
        let s = crate::fs::path_string(&abs);
        if !out.contains(&s) {
            out.push(s);
        }
    }
    out
}

/// Paths of the current process (skips argv[0]).
pub fn initial_paths() -> Vec<String> {
    let cwd = std::env::current_dir().ok();
    paths_from_args(std::env::args().skip(1), cwd.as_deref())
}

/// Forward paths to the frontend, or queue them until it has started.
pub fn dispatch_open_paths(app: &tauri::AppHandle, paths: Vec<String>) {
    if paths.is_empty() {
        return;
    }
    if let Some(state) = app.try_state::<StartupPaths>() {
        if let Some(ready) = state.queue_or_emit(paths) {
            let _ = app.emit(OPEN_PATHS_EVENT, ready);
        }
    }
}

/// Bring the main window to the front.
pub fn focus_main_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// Called by the single-instance plugin in the FIRST instance when a second one starts.
pub fn on_second_instance(app: &tauri::AppHandle, argv: Vec<String>, cwd: String) {
    let paths = paths_from_args(argv.iter().skip(1), Some(Path::new(&cwd)));
    dispatch_open_paths(app, paths);
    focus_main_window(app);
}

/// Match the native window background to the OS theme so there is no white flash in dark
/// mode before the page paints, then show the window (it is created hidden).
pub fn prepare_main_window(app: &tauri::App) {
    let Some(window) = app.get_webview_window("main") else { return };
    let dark = matches!(window.theme(), Ok(tauri::Theme::Dark));
    let color = if dark { tauri::window::Color(22, 24, 29, 255) } else { tauri::window::Color(255, 255, 255, 255) };
    let _ = window.set_background_color(Some(color));
    let _ = window.show();
}

#[tauri::command]
pub fn app_info(app: tauri::AppHandle, startup: tauri::State<'_, StartupPaths>) -> Result<AppInfo, String> {
    let location = crate::settings::storage_location(&app)?;
    Ok(AppInfo {
        version: app.package_info().version.to_string(),
        platform: platform_name(),
        portable: location.portable,
        initial_paths: startup.take(),
        tauri_version: tauri::VERSION,
        webview_version: tauri::webview_version().ok(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn args(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn flags_and_missing_paths_are_ignored() {
        let dir = tempfile::tempdir().unwrap();
        let f = dir.path().join("a.md");
        fs::write(&f, "").unwrap();
        let got = paths_from_args(
            args(&["--mcp-stdio", "-v", f.to_str().unwrap(), "/definitely/missing.md", ""]),
            Some(dir.path()),
        );
        assert_eq!(got, vec![f.to_string_lossy().into_owned()]);
    }

    #[test]
    fn relative_paths_resolve_against_cwd_and_are_deduplicated() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("a.md"), "").unwrap();
        fs::create_dir(dir.path().join("docs")).unwrap();
        let got = paths_from_args(args(&["a.md", "docs", "./a.md"]), Some(dir.path()));
        assert_eq!(got.len(), 2);
        assert!(got.iter().all(|p| Path::new(p).is_absolute()));
        assert!(got[0].ends_with("a.md") && got[1].ends_with("docs"));
    }

    #[test]
    fn double_dash_allows_dash_prefixed_names() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("-weird.md"), "").unwrap();
        assert!(paths_from_args(args(&["-weird.md"]), Some(dir.path())).is_empty());
        assert_eq!(paths_from_args(args(&["--", "-weird.md"]), Some(dir.path())).len(), 1);
    }

    #[cfg(unix)]
    #[test]
    fn file_urls_are_decoded() {
        let dir = tempfile::tempdir().unwrap();
        let f = dir.path().join("my file.md");
        fs::write(&f, "").unwrap();
        let url = format!("file://{}", f.to_string_lossy().replace(' ', "%20"));
        assert_eq!(paths_from_args([url], None), vec![f.to_string_lossy().into_owned()]);
    }

    #[test]
    fn startup_paths_queue_until_the_frontend_is_ready() {
        let s = StartupPaths::with_initial(vec!["a".into()]);
        assert_eq!(s.queue_or_emit(vec!["b".into()]), None);
        assert_eq!(s.take(), vec!["a".to_string(), "b".to_string()]);
        assert_eq!(s.queue_or_emit(vec!["c".into()]), Some(vec!["c".to_string()]));
        assert!(s.take().is_empty());
    }

    #[test]
    fn platform_name_is_a_known_value() {
        assert!(["linux", "windows", "macos"].contains(&platform_name()));
    }
}
