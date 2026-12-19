//! PDF export: prints a self-contained HTML document to a PDF file using the
//! platform webview. CONTRACT: the `pdf_export` command below.
//!
//! # How it works
//!
//! 1. The options are validated (page size, margins leave at least 20 mm of content, the
//!    output path is absolute and its folder exists).
//! 2. The HTML is written, with a UTF-8 BOM and a few injected tags (see below), to
//!    `<temp>/jsi-markdown-pdf-XXXX/document.html`.
//! 3. A hidden, undecorated, task-bar-less helper window labelled `pdf-export-<n>` is
//!    created on `about:blank`; its page scripts are disabled natively (Linux, Windows),
//!    then it navigates to the `file://` URL of that document. It cannot navigate
//!    anywhere else nor open windows. Being a `file://` page it is not a local origin for
//!    Tauri (the custom-protocol IPC rejects its `null` origin; the postMessage fallback
//!    goes through the ACL, which requires a capability for non-local origins, and no
//!    capability names `pdf-export-*`). Do NOT serve it from a custom URI scheme: Tauri
//!    treats every registered scheme as local, and without an app ACL manifest
//!    (`build.rs`) local origins may call every app command.
//! 4. Once the page has loaded, a host-evaluated script waits for every image (lazy
//!    images are made eager) and for `document.fonts.ready`; the host polls it.
//! 5. The native print engine prints the page silently to a partial file next to the
//!    destination (WebKitGTK `PrintOperation` + GTK print-to-file, WebView2 `PrintToPdf`,
//!    WKWebView `NSPrintOperation` saving to a URL). The partial file is checked to be a
//!    PDF and renamed over the destination, so a failed export never truncates an
//!    existing file.
//! 6. The window, the temp directory and the partial file are removed on every path
//!    (success, error, timeout, cancellation): they are owned by drop guards.
//!
//! Loading (load + images + fonts) times out after 30 s, printing after 120 s. Exports
//! can run concurrently; nothing blocks the main thread.
//!
//! # What the HTML handed to `pdf_export` must (not) contain
//!
//! **Page geometry is owned by the native print settings** built from `PdfOptions`
//! (paper size, orientation, the four margins). Therefore the document:
//!
//! - must NOT contain any `@page` rule (no `size`, no `margin`, not even
//!   `@page { margin: 0 }`). Measured on WebKitGTK: the sheet size and margins stay those
//!   of the options, but `@page { size: A3 landscape; margin: 0 }` made WebKit lay the
//!   content out for the larger page and scale it down (13 pages became 10, smaller
//!   text). Chromium (Windows) is documented to let `@page` override the print
//!   settings' size and margins (not verified here). Either way it breaks the options.
//! - should not add its own page-sized padding on `html`/`body`: the margins are already
//!   applied. Keep `body { margin: 0 }` and let the content flow at the full printable
//!   width (`max-width: none` for the themed container in print).
//! - must constrain its width: nothing may be wider than the printable width. Measured
//!   on WebKitGTK: overflowing content is CLIPPED at the right margin, never shrunk
//!   (a 1400 px SVG, a long `<pre>` line and a 25-column table were all cut). Use
//!   `img, svg, video { max-width: 100%; height: auto }`,
//!   `pre { white-space: pre-wrap; overflow-wrap: anywhere }`,
//!   `table { width: 100%; table-layout: auto } td, th { overflow-wrap: anywhere }`,
//!   `.katex-display { overflow: visible }` and long URLs `overflow-wrap: anywhere`.
//!   (macOS uses "fit to width" pagination and might shrink instead: do not rely on it.)
//! - MAY use page-break rules: `break-before/after: page`, `break-inside: avoid`
//!   (and the legacy `page-break-*` aliases for older WebKit). Recommended:
//!   `pre, table, figure, img, svg, blockquote, .katex-display { break-inside: avoid }`,
//!   `h1, h2, h3, h4 { break-after: avoid }`.
//!
//! **Backgrounds are owned by `printBackground`.** An injected `!important` rule sets
//! `print-color-adjust` to `exact` (backgrounds printed) or `economy` (CSS background
//! colours and images dropped) on every element, and the native setting is set to match
//! where one exists. A `print-color-adjust` rule in the document has no effect (measured:
//! `exact` in the document with `printBackground: false` still gives no backgrounds; and
//! `exact` alone, with the native WebKit setting off, does print them, which is what
//! macOS relies on). Not affected by the option: `<img>` content and SVG `fill`s are
//! always printed. In economy mode WebKit darkens very light text so it stays visible
//! (white text on a dropped blue band came out light grey), Chromium may not: with
//! `printBackground: false` use a light theme (dark text on white).
//!
//! **Colours and media.** The document is laid out with `@media print`, and the helper
//! webview follows the OS colour scheme, so `prefers-color-scheme` may be `dark`: the
//! export CSS must not depend on it (set explicit colours and `color-scheme: light`).
//!
//! **Self-contained.** Everything must be inline: CSS in `<style>`, fonts as `data:`
//! URIs in `@font-face` (KaTeX fonts included), diagrams as inline `<svg>`, images as
//! `data:` URIs (preferred) or absolute `file://` URLs (verified on Linux; a sandboxed
//! macOS build could not read files outside the temp folder, so prefer `data:`).
//! Do NOT use `asset:` / `http://asset.localhost` URLs (`convertFileSrc`) and do not
//! rely on relative URLs: the document lives in a temp folder, and `<base>` is blocked
//! by the injected CSP. Remote
//! `https:` images load but delay the export and fail it if the network hangs past the
//! timeout. Do not use `loading="lazy"` (it is overridden anyway).
//!
//! **No script.** Scripts never run: the CSP `script-src 'none'` is injected first thing
//! after the doctype, and page scripts are disabled natively on Linux and Windows (on
//! macOS only the CSP applies; verified on WebKitGTK that the CSP alone blocks inline
//! scripts, event handlers and a script placed before `<head>`). Anything dynamic (Mermaid, KaTeX, highlighting) must
//! already be rendered to static HTML/SVG. Forms, iframes, objects and embeds are blocked.
//!
//! **Encoding.** Any Rust `String` is fine: the file is written as UTF-8 with a BOM.
//! Include `<meta charset="utf-8">` anyway and a `<title>` (used as the PDF title by some
//! engines).
//!
//! **Size.** Multi-megabyte documents are fine (the file is loaded through a `file://`
//! URL, not through `loadHTML`/`NavigateToString`, which has a 2 MB limit on WebView2).
//!
//! # Integration
//!
//! - The window-state plugin must ignore helper windows: `with_filter(|l|
//!   !pdf::is_helper_window_label(l))` (done in `lib.rs`).
//! - No capability may target `"*"` or `pdf-export-*` windows.
//! - Debug builds only: `JSI_MARKDOWN_PDF_SMOKE=<jobs.json>` runs a headless smoke test
//!   (see `smoke.rs`) instead of starting the application UI.

mod background;
mod page;

#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "linux")]
use linux as platform;

#[cfg(target_os = "windows")]
mod windows;
#[cfg(target_os = "windows")]
use self::windows as platform;

#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "macos")]
use macos as platform;

#[cfg(not(any(target_os = "linux", target_os = "windows", target_os = "macos")))]
mod platform {
    use super::page::PageGeometry;
    use super::Done;
    pub fn harden(_: &tauri::webview::PlatformWebview, _: &PageGeometry) -> Result<(), String> {
        Err("PDF export is not supported on this platform".into())
    }
    pub fn print(_: &tauri::webview::PlatformWebview, _: &PageGeometry, _: &std::path::Path, done: super::Done) {
        let _ = done.send(Err("PDF export is not supported on this platform".into()));
    }
}

#[cfg(debug_assertions)]
mod smoke;

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant, SystemTime};

use serde::Deserialize;
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{AppHandle, Runtime, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tokio::sync::{mpsc, oneshot};


#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfOptions {
    /// "A4" | "A5" | "A3" | "Letter" | "Legal"
    pub page_size: String,
    pub landscape: bool,
    /// Margins in millimetres.
    pub margin_top: f64,
    pub margin_right: f64,
    pub margin_bottom: f64,
    pub margin_left: f64,
    pub print_background: bool,
    /// `#rrggbb` painted over the whole sheet, margins included, under the content
    /// (only with `print_background`). Absent or white: nothing is added.
    #[serde(default)]
    pub background: Option<String>,
}

/// Render `html` (a complete, self-contained document) to a PDF at `path`.
#[tauri::command]
pub async fn pdf_export(
    app: tauri::AppHandle,
    html: String,
    path: String,
    options: PdfOptions,
) -> Result<(), String> {
    export(&app, html, &path, &options, Tuning::default()).await
}

/// Whether a window label belongs to a PDF helper window (for the window-state plugin).
pub fn is_helper_window_label(label: &str) -> bool {
    page::is_helper_label(label)
}

/// Debug builds: true when the PDF smoke test was requested through the environment.
pub fn smoke_test_requested() -> bool {
    #[cfg(debug_assertions)]
    {
        smoke::requested()
    }
    #[cfg(not(debug_assertions))]
    {
        false
    }
}

/// Debug builds: run the smoke test, then exit the application.
pub fn start_smoke_test(app: &AppHandle) {
    #[cfg(debug_assertions)]
    smoke::start(app.clone());
    #[cfg(not(debug_assertions))]
    let _ = app;
}

/// Completion channel of a native print job.
pub(crate) type Done = oneshot::Sender<Result<(), String>>;

#[derive(Debug, Clone, Copy)]
pub(crate) struct Tuning {
    /// Page load, images and fonts.
    pub load: Duration,
    /// Native print job.
    pub print: Duration,
    /// Smoke test only: leave page scripts enabled and skip the injected CSP, to prove
    /// that the IPC is still unreachable from the helper window.
    #[cfg(debug_assertions)]
    pub allow_page_scripts: bool,
}

impl Default for Tuning {
    fn default() -> Self {
        Self {
            load: Duration::from_secs(30),
            print: Duration::from_secs(120),
            #[cfg(debug_assertions)]
            allow_page_scripts: false,
        }
    }
}

impl Tuning {
    fn allow_page_scripts(&self) -> bool {
        #[cfg(debug_assertions)]
        {
            self.allow_page_scripts
        }
        #[cfg(not(debug_assertions))]
        {
            false
        }
    }
}

static SEQUENCE: AtomicU64 = AtomicU64::new(1);

/// Temp directories older than this are leftovers of a crash and are removed.
const STALE_TEMP_AGE: Duration = Duration::from_secs(3600);
const POLL_INTERVAL: Duration = Duration::from_millis(40);

/// Destroys the helper window when dropped (success, error, timeout or cancellation).
struct HelperWindow<R: Runtime>(WebviewWindow<R>);

impl<R: Runtime> Drop for HelperWindow<R> {
    fn drop(&mut self) {
        let _ = self.0.destroy();
    }
}

pub(crate) async fn export<R: Runtime>(
    app: &AppHandle<R>,
    html: String,
    path: &str,
    options: &PdfOptions,
    tuning: Tuning,
) -> Result<(), String> {
    let geometry = page::validate_options(options)?;
    let sheet_background = options
        .background
        .as_deref()
        .filter(|_| options.print_background)
        .and_then(background::parse_color)
        .filter(|&rgb| rgb != (255, 255, 255));
    let output = page::validate_output_path(path)?;
    if html.trim().is_empty() {
        return Err("The document to print is empty".into());
    }

    // Write the document and reserve the partial output file off the async runtime.
    let out_dir = output.parent().map(Path::to_path_buf).unwrap_or_default();
    let out_name = output.file_name().map(|n| n.to_os_string()).unwrap_or_default();
    let sequence = SEQUENCE.fetch_add(1, Ordering::Relaxed);
    let allow_scripts = tuning.allow_page_scripts();
    let (temp_dir, html_path, partial) = tauri::async_runtime::spawn_blocking(move || {
        sweep_stale_temp_dirs();
        let prepared = if allow_scripts {
            format!("\u{feff}{html}")
        } else {
            page::prepare_html(&html, geometry.print_background)
        };
        drop(html);
        let dir = tempfile::Builder::new()
            .prefix(page::TEMP_DIR_PREFIX)
            .tempdir()
            .map_err(|e| format!("Cannot create a temporary folder for the PDF export: {e}"))?;
        let html_path = dir.path().join(page::TEMP_HTML_NAME);
        std::fs::write(&html_path, prepared.as_bytes())
            .map_err(|e| format!("Cannot write the temporary document for the PDF export: {e}"))?;
        // Created with the default permissions (umask), unlike `tempfile`'s 0600 files,
        // because it becomes the user's document.
        let partial_path = out_dir.join(page::partial_name(&out_name, sequence));
        std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&partial_path)
            .map_err(|e| format!("Cannot write in {}: {e}", out_dir.display()))?;
        // Deleted on drop unless persisted. Cannot fail: the path is absolute.
        let partial = tempfile::TempPath::try_from_path(&partial_path).map_err(|e| {
            let _ = std::fs::remove_file(&partial_path);
            format!("Cannot write in {}: {e}", out_dir.display())
        })?;
        Ok::<_, String>((dir, html_path, partial))
    })
    .await
    .map_err(|e| format!("PDF export task failed: {e}"))??;

    let html_url = Url::from_file_path(&html_path)
        .map_err(|_| format!("Cannot build a URL for {}", html_path.display()))?;

    let label = page::helper_label(sequence);
    let (loaded_tx, mut loaded_rx) = mpsc::unbounded_channel::<Url>();
    let allowed = html_path.clone();
    let window = WebviewWindowBuilder::new(
        app,
        &label,
        WebviewUrl::External(Url::parse("about:blank").expect("static URL")),
    )
    .title("JSI Markdown PDF export")
    .visible(false)
    .focused(false)
    .skip_taskbar(true)
    .decorations(false)
    .inner_size(1024.0, 768.0)
    .devtools(false)
    .disable_drag_drop_handler()
    .on_navigation(move |url| url.scheme() == "about" || page::same_file_url(url, &allowed))
    .on_new_window(|_, _| NewWindowResponse::Deny)
    .on_page_load(move |_, payload| {
        if payload.event() == PageLoadEvent::Finished {
            let _ = loaded_tx.send(payload.url().clone());
        }
    })
    .build()
    .map_err(|e| format!("Cannot create the PDF export webview: {e}"))?;
    let helper = HelperWindow(window);
    let window = &helper.0;

    // Disable page scripts and apply native settings before the document loads.
    if !allow_scripts {
        run_on_webview(window, move |webview| platform::harden(&webview, &geometry)).await?;
    }
    window
        .navigate(html_url)
        .map_err(|e| format!("Cannot load the document to print: {e}"))?;

    let deadline = Instant::now() + tuning.load;
    let load_timeout = || format!("The document did not finish loading within {} s", tuning.load.as_secs());
    let loaded = tokio::time::timeout_at(deadline.into(), async {
        while let Some(url) = loaded_rx.recv().await {
            if page::same_file_url(&url, &html_path) {
                return true;
            }
        }
        false
    })
    .await
    .map_err(|_| load_timeout())?;
    if !loaded {
        return Err("The PDF export webview was closed".into());
    }

    // Wait for images and fonts.
    window
        .eval(page::READY_SCRIPT)
        .map_err(|e| format!("Cannot inspect the document to print: {e}"))?;
    let (poll_tx, mut poll_rx) = mpsc::unbounded_channel::<String>();
    loop {
        let tx = poll_tx.clone();
        window
            .eval_with_callback(page::POLL_SCRIPT, move |json| {
                let _ = tx.send(json);
            })
            .map_err(|e| format!("Cannot inspect the document to print: {e}"))?;
        match tokio::time::timeout_at(deadline.into(), poll_rx.recv()).await {
            Err(_) => return Err(load_timeout()),
            Ok(None) => return Err("The PDF export webview was closed".into()),
            Ok(Some(json)) if page::poll_result_is_ready(&json) => break,
            Ok(Some(_)) => {}
        }
        if Instant::now() + POLL_INTERVAL >= deadline {
            return Err(load_timeout());
        }
        tokio::time::sleep(POLL_INTERVAL).await;
    }

    // Print.
    let (done_tx, done_rx) = oneshot::channel();
    let partial_path: PathBuf = partial.to_path_buf();
    window
        .with_webview(move |webview| platform::print(&webview, &geometry, &partial_path, done_tx))
        .map_err(|e| format!("Cannot reach the PDF export webview: {e}"))?;
    match tokio::time::timeout(tuning.print, done_rx).await {
        Err(_) => return Err(format!("Printing to PDF did not finish within {} s", tuning.print.as_secs())),
        Ok(Err(_)) => return Err("The PDF print job was abandoned".into()),
        Ok(Ok(result)) => result?,
    }
    drop(helper);

    // Check the result and move it into place.
    tauri::async_runtime::spawn_blocking(move || {
        let mut head = [0u8; 8];
        let n = std::fs::File::open(&partial)
            .and_then(|mut f| std::io::Read::read(&mut f, &mut head))
            .map_err(|e| format!("Cannot read the generated PDF: {e}"))?;
        if !page::looks_like_pdf(&head[..n]) {
            return Err("The print engine did not produce a PDF file".to_string());
        }
        // Best effort: a PDF that cannot be patched is delivered as printed.
        if let Some(rgb) = sheet_background {
            if let Some(patched) = std::fs::read(&partial).ok().and_then(|pdf| background::add_page_background(&pdf, rgb)) {
                let _ = std::fs::write(&partial, patched);
            }
        }
        partial
            .persist(&output)
            .map_err(|e| format!("Cannot write {}: {}", output.display(), e.error))?;
        drop(temp_dir);
        Ok(())
    })
    .await
    .map_err(|e| format!("PDF export task failed: {e}"))?
}

/// Run `f` with the native webview on the main thread and wait for its result.
async fn run_on_webview<R, F>(window: &WebviewWindow<R>, f: F) -> Result<(), String>
where
    R: Runtime,
    F: FnOnce(tauri::webview::PlatformWebview) -> Result<(), String> + Send + 'static,
{
    let (tx, rx) = oneshot::channel();
    window
        .with_webview(move |webview| {
            let _ = tx.send(f(webview));
        })
        .map_err(|e| format!("Cannot reach the PDF export webview: {e}"))?;
    rx.await.map_err(|_| "The PDF export webview was closed".to_string())?
}

/// Remove temp directories left behind by a crash (or by a file still locked by the
/// webview when the export finished, which can happen on Windows).
fn sweep_stale_temp_dirs() {
    let Ok(entries) = std::fs::read_dir(std::env::temp_dir()) else { return };
    let now = SystemTime::now();
    for entry in entries.flatten() {
        let name = entry.file_name();
        if !name.to_str().is_some_and(page::is_temp_dir_name) {
            continue;
        }
        let old = entry
            .metadata()
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| now.duration_since(t).ok())
            .is_some_and(|age| age > STALE_TEMP_AGE);
        if old && entry.file_type().is_ok_and(|t| t.is_dir()) {
            let _ = std::fs::remove_dir_all(entry.path());
        }
    }
}
