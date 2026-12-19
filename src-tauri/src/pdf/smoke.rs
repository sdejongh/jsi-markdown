//! Debug-only headless smoke test of the PDF export (compiled out of release builds).
//!
//! `JSI_MARKDOWN_PDF_SMOKE=/path/jobs.json jsi-markdown` starts the application without
//! showing any window (`lib.rs` skips the single-instance and window-state plugins and
//! never shows the main window), runs the jobs, prints one line per job on stdout and
//! exits with status 0 when every job had the expected outcome, 1 otherwise.
//!
//! ```json
//! { "groups": [
//!     [ { "html": "/abs/in.html", "output": "/abs/out.pdf",
//!         "options": { "pageSize": "A4", "landscape": false, "marginTop": 10,
//!                      "marginRight": 10, "marginBottom": 10, "marginLeft": 10,
//!                      "printBackground": true },
//!         "loadTimeoutMs": 30000, "expectError": false } ]
//! ] }
//! ```
//! Groups run one after the other; the jobs of a group run concurrently.

use std::time::Duration;

use serde::Deserialize;
use tauri::{AppHandle, Manager};

use super::{export, PdfOptions, Tuning};

const ENV: &str = "JSI_MARKDOWN_PDF_SMOKE";

#[derive(Deserialize)]
struct Plan {
    groups: Vec<Vec<Job>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Job {
    html: String,
    output: String,
    options: PdfOptions,
    load_timeout_ms: Option<u64>,
    #[serde(default)]
    expect_error: bool,
    #[serde(default)]
    allow_page_scripts: bool,
}

pub fn requested() -> bool {
    std::env::var_os(ENV).is_some()
}

pub fn start(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let ok = run(&app).await;
        // Window destruction is asynchronous: give the event loop a moment.
        tokio::time::sleep(Duration::from_millis(500)).await;
        // Every helper window must be gone; only the hidden main window may remain.
        let left: Vec<String> =
            app.webview_windows().keys().filter(|l| super::is_helper_window_label(l)).cloned().collect();
        println!("pdf-smoke: helper windows left: {left:?}");
        app.exit(if ok && left.is_empty() { 0 } else { 1 });
    });
}

async fn run(app: &AppHandle) -> bool {
    let plan_path = std::env::var(ENV).unwrap_or_default();
    let plan: Plan = match std::fs::read_to_string(&plan_path)
        .map_err(|e| e.to_string())
        .and_then(|s| serde_json::from_str(&s).map_err(|e| e.to_string()))
    {
        Ok(plan) => plan,
        Err(e) => {
            println!("pdf-smoke: cannot read {plan_path}: {e}");
            return false;
        }
    };
    let mut all_ok = true;
    for group in plan.groups {
        let tasks: Vec<_> = group
            .into_iter()
            .map(|job| {
                let app = app.clone();
                tauri::async_runtime::spawn(async move {
                    let html = std::fs::read_to_string(&job.html).unwrap_or_default();
                    let mut tuning = Tuning { allow_page_scripts: job.allow_page_scripts, ..Tuning::default() };
                    if let Some(ms) = job.load_timeout_ms {
                        tuning.load = Duration::from_millis(ms);
                    }
                    let started = std::time::Instant::now();
                    let result = export(&app, html, &job.output, &job.options, tuning).await;
                    let ms = started.elapsed().as_millis();
                    let ok = result.is_err() == job.expect_error;
                    match &result {
                        Ok(()) => println!("pdf-smoke: {} OK {} ({ms} ms)", if ok { "PASS" } else { "FAIL" }, job.output),
                        Err(e) => {
                            println!("pdf-smoke: {} ERR {} ({ms} ms): {e}", if ok { "PASS" } else { "FAIL" }, job.output)
                        }
                    }
                    ok
                })
            })
            .collect();
        for task in tasks {
            all_ok &= task.await.unwrap_or(false);
        }
    }
    all_ok
}
