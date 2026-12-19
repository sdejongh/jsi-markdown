//! Embedded MCP server. CONTRACT: the items below are used by `lib.rs`.
//!
//! - `McpState`: managed Tauri state.
//! - `mcp_start` / `mcp_stop` / `mcp_status`: lifecycle commands.
//! - `mcp_respond`: the webview's answer to a bridge request sent with the
//!   `mcp://request` event (`{ id, method, params }`).
//! - `run_stdio_bridge_if_requested`: `--mcp-stdio` mode.

use serde::Serialize;
use serde_json::Value;

#[derive(Default)]
pub struct McpState {}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct McpStatus {
    pub running: bool,
    pub port: Option<u16>,
    pub url: Option<String>,
    pub error: Option<String>,
}

/// Returns true when the process was started as a stdio bridge and has
/// finished its work (the caller must then exit without creating a window).
pub fn run_stdio_bridge_if_requested() -> bool {
    false
}

#[tauri::command]
pub async fn mcp_start(
    _app: tauri::AppHandle,
    _state: tauri::State<'_, McpState>,
    _port: u16,
    _token: String,
) -> Result<McpStatus, String> {
    Err("The MCP server is not implemented yet".into())
}

#[tauri::command]
pub async fn mcp_stop(_state: tauri::State<'_, McpState>) -> Result<McpStatus, String> {
    Ok(McpStatus::default())
}

#[tauri::command]
pub async fn mcp_status(_state: tauri::State<'_, McpState>) -> Result<McpStatus, String> {
    Ok(McpStatus::default())
}

#[tauri::command]
pub async fn mcp_respond(
    _state: tauri::State<'_, McpState>,
    _id: String,
    _ok: bool,
    _result: Option<Value>,
    _error: Option<String>,
) -> Result<(), String> {
    Ok(())
}
