//! Embedded MCP server. CONTRACT: the items below are used by `lib.rs`.
//!
//! - `McpState`: managed Tauri state.
//! - `mcp_start` / `mcp_stop` / `mcp_status`: lifecycle commands.
//! - `mcp_respond`: the webview's answer to a bridge request sent with the
//!   `mcp://request` event (`{ id, method, params }`).
//! - `run_stdio_bridge_if_requested`: `--mcp-stdio` mode.
//!
//! Layout:
//! - `server`: MCP handler (tool catalogue from `src/lib/mcp/tools.json`), forwards
//!   tool calls through a `bridge::Bridge`.
//! - `bridge`: request/response correlation with the webview.
//! - `http`: Streamable HTTP on 127.0.0.1 with token, Host and Origin checks.
//! - `endpoint`: the `mcp-endpoint.json` runtime file read by the stdio bridge.
//! - `stdio`: `--mcp-stdio` relay mode.

mod bridge;
mod endpoint;
mod http;
mod server;
mod stdio;
#[cfg(test)]
mod tests;

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use serde::Serialize;
use serde_json::Value;
use tokio_util::sync::CancellationToken;

use bridge::{PendingRequests, TauriBridge};
use server::{McpHandler, ProtectedPaths, Timeouts};

#[derive(Default)]
pub struct McpState {
    /// Serialises start/stop.
    lifecycle: tokio::sync::Mutex<Lifecycle>,
    pending: Arc<PendingRequests>,
    /// What must be undone synchronously when the window goes away.
    exit_cleanup: Arc<Mutex<Option<ExitCleanup>>>,
}

#[derive(Default)]
struct Lifecycle {
    server: Option<http::RunningServer>,
    storage_dir: Option<PathBuf>,
    error: Option<String>,
    exit_hook_installed: bool,
}

struct ExitCleanup {
    cancel: CancellationToken,
    storage_dir: Option<PathBuf>,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct McpStatus {
    pub running: bool,
    pub port: Option<u16>,
    pub url: Option<String>,
    pub error: Option<String>,
    /// Absolute path of the executable to use for the `--mcp-stdio` bridge.
    pub executable_path: Option<String>,
}

/// Returns true when the process was started as a stdio bridge and has
/// finished its work (the caller must then exit without creating a window).
pub fn run_stdio_bridge_if_requested() -> bool {
    stdio::run_if_requested()
}

fn endpoint_url(port: u16) -> String {
    format!("http://127.0.0.1:{port}{}", http::MCP_PATH)
}

/// The executable an MCP client should launch with `--mcp-stdio`: the
/// `.AppImage` file itself (its mounted executable path is temporary), else
/// the current executable.
fn executable_path() -> Option<String> {
    if let Some(image) = std::env::var_os("APPIMAGE").filter(|v| !v.is_empty()) {
        return Some(PathBuf::from(image).to_string_lossy().into_owned());
    }
    std::env::current_exe().ok().map(|p| p.to_string_lossy().into_owned())
}

fn status_of(lifecycle: &Lifecycle) -> McpStatus {
    let port = lifecycle.server.as_ref().map(|s| s.port);
    McpStatus {
        running: port.is_some(),
        port,
        url: port.map(endpoint_url),
        error: lifecycle.error.clone(),
        executable_path: executable_path(),
    }
}

fn valid_token(token: &str) -> bool {
    token.len() >= 32 && token.len() <= 256 && token.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

async fn stop_locked(state: &McpState, lifecycle: &mut Lifecycle) {
    *state.exit_cleanup.lock().unwrap_or_else(|e| e.into_inner()) = None;
    if let Some(server) = lifecycle.server.take() {
        server.stop().await;
    }
    state.pending.cancel_all();
    if let Some(dir) = &lifecycle.storage_dir {
        endpoint::remove(dir);
    }
}

/// Stop the server and remove the endpoint file when the main window is destroyed (app exit).
fn install_exit_hook(app: &tauri::AppHandle, cleanup: Arc<Mutex<Option<ExitCleanup>>>) -> bool {
    use tauri::Manager;
    let Some(window) = app.get_webview_window(bridge::MAIN_WINDOW) else { return false };
    window.on_window_event(move |event| {
        if let tauri::WindowEvent::Destroyed = event {
            if let Some(cleanup) = cleanup.lock().unwrap_or_else(|e| e.into_inner()).take() {
                cleanup.cancel.cancel();
                if let Some(dir) = &cleanup.storage_dir {
                    endpoint::remove(dir);
                }
            }
        }
    });
    true
}

#[tauri::command]
pub async fn mcp_start(
    app: tauri::AppHandle,
    state: tauri::State<'_, McpState>,
    port: u16,
    token: String,
) -> Result<McpStatus, String> {
    if port == 0 {
        return Err("Invalid MCP port: 0".into());
    }
    if !valid_token(&token) {
        return Err("Invalid MCP token: expected at least 32 letters or digits".into());
    }
    let mut lifecycle = state.lifecycle.lock().await;
    if let Some(server) = &lifecycle.server {
        if server.port == port && http::constant_time_eq(server.token.as_bytes(), token.as_bytes()) {
            return Ok(status_of(&lifecycle));
        }
    }
    stop_locked(&state, &mut lifecycle).await;
    lifecycle.error = None;

    let storage_dir = crate::settings::storage_location(&app).map(|l| l.dir).ok();
    lifecycle.storage_dir = storage_dir.clone();
    if !lifecycle.exit_hook_installed {
        lifecycle.exit_hook_installed = install_exit_hook(&app, state.exit_cleanup.clone());
    }

    let bridge = Arc::new(TauriBridge { app: app.clone(), pending: state.pending.clone() });
    let handler = McpHandler::new(bridge, ProtectedPaths::new(storage_dir.clone()), Timeouts::default());
    match http::start(port, token.clone(), handler).await {
        Ok(server) => {
            *state.exit_cleanup.lock().unwrap_or_else(|e| e.into_inner()) =
                Some(ExitCleanup { cancel: server.cancel.clone(), storage_dir: storage_dir.clone() });
            let info = endpoint::EndpointInfo { url: endpoint_url(server.port), port: server.port, token, pid: std::process::id() };
            lifecycle.server = Some(server);
            match &storage_dir {
                Some(dir) => {
                    if let Err(e) = endpoint::write(dir, &info) {
                        lifecycle.error = Some(format!("The server runs, but the stdio bridge will not find it: {e}"));
                    }
                }
                None => lifecycle.error = Some("The server runs, but the settings folder is unknown: the stdio bridge will not find it".into()),
            }
        }
        Err(e) => lifecycle.error = Some(e),
    }
    Ok(status_of(&lifecycle))
}

#[tauri::command]
pub async fn mcp_stop(state: tauri::State<'_, McpState>) -> Result<McpStatus, String> {
    let mut lifecycle = state.lifecycle.lock().await;
    stop_locked(&state, &mut lifecycle).await;
    lifecycle.error = None;
    Ok(status_of(&lifecycle))
}

#[tauri::command]
pub async fn mcp_status(state: tauri::State<'_, McpState>) -> Result<McpStatus, String> {
    Ok(status_of(&*state.lifecycle.lock().await))
}

#[tauri::command]
pub async fn mcp_respond(
    state: tauri::State<'_, McpState>,
    id: String,
    ok: bool,
    result: Option<Value>,
    error: Option<String>,
) -> Result<(), String> {
    let reply = if ok { Ok(result.unwrap_or(Value::Null)) } else { Err(error.unwrap_or_else(|| "Unknown error".into())) };
    // Late answers (after a timeout) are ignored.
    state.pending.resolve(&id, reply);
    Ok(())
}
