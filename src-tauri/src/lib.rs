//! JSI Markdown backend.
//!
//! The IPC contract (command names, arguments, events) is defined by
//! `src/lib/platform/tauri.ts` on the frontend side.

mod mcp;
mod pdf;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // When started as `jsi-markdown --mcp-stdio`, the process is only a stdio
    // bridge to the MCP server of the running application: no window is created.
    if mcp::run_stdio_bridge_if_requested() {
        return;
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(mcp::McpState::default())
        .invoke_handler(tauri::generate_handler![
            pdf::pdf_export,
            mcp::mcp_start,
            mcp::mcp_stop,
            mcp::mcp_status,
            mcp::mcp_respond,
        ])
        .run(tauri::generate_context!())
        .expect("error while running JSI Markdown");
}
