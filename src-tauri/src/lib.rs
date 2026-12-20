//! JSI Markdown backend.
//!
//! The IPC contract (command names, arguments, events) is defined by
//! `src/lib/platform/tauri.ts` on the frontend side.

mod app;
mod backup;
#[cfg(target_os = "linux")]
mod color_scheme;
mod fs;
mod mcp;
mod pandoc;
mod pdf;
mod search;
mod settings;
mod watcher;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // When started as `jsi-markdown --mcp-stdio`, the process is only a stdio
    // bridge to the MCP server of the running application: no window is created.
    if mcp::run_stdio_bridge_if_requested() {
        return;
    }

    let startup = app::StartupPaths::with_initial(app::initial_paths());

    // Debug builds only: headless PDF export smoke test (no window shown, no plugin state).
    let pdf_smoke = pdf::smoke_test_requested();

    let mut builder = tauri::Builder::default();
    if !pdf_smoke {
        builder = builder
            // Must be the first plugin: a second launch forwards its arguments and exits.
            .plugin(tauri_plugin_single_instance::init(app::on_second_instance))
            .plugin(
                tauri_plugin_window_state::Builder::default()
                    // The window is created hidden and shown by `prepare_main_window`.
                    .with_state_flags(
                        tauri_plugin_window_state::StateFlags::all() - tauri_plugin_window_state::StateFlags::VISIBLE,
                    )
                    // Hidden PDF export helper windows are never remembered.
                    .with_filter(|label| !pdf::is_helper_window_label(label))
                    .build(),
            );
    }
    let builder = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(mcp::McpState::default())
        .manage(startup)
        .manage(watcher::WatcherState::default())
        .setup(move |app| {
            if pdf_smoke {
                pdf::start_smoke_test(app.handle());
                return Ok(());
            }
            #[cfg(target_os = "linux")]
            color_scheme::follow_desktop();
            app::prepare_main_window(app);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app::app_info,
            fs::fs_read_text,
            fs::fs_write_text,
            fs::fs_read_binary,
            fs::fs_write_binary,
            fs::fs_read_dir,
            fs::fs_stat,
            fs::fs_create_dir,
            fs::fs_rename,
            fs::fs_remove,
            watcher::fs_watch,
            watcher::fs_unwatch,
            search::fs_search,
            settings::settings_load,
            settings::settings_save,
            backup::backup_list,
            backup::backup_write,
            backup::backup_remove,
            backup::backup_clear,
            pandoc::pandoc_version,
            pandoc::pandoc_convert,
            pdf::pdf_export,
            mcp::mcp_start,
            mcp::mcp_stop,
            mcp::mcp_status,
            mcp::mcp_respond,
        ]);

    let app = builder
        .build(tauri::generate_context!())
        .expect("error while building JSI Markdown");

    app.run(|handle, event| match event {
        // macOS: files opened from the Finder (double click, "Open With", drop on the Dock icon).
        #[cfg(target_os = "macos")]
        tauri::RunEvent::Opened { urls } => {
            let paths: Vec<String> = urls
                .iter()
                .filter_map(|u| u.to_file_path().ok())
                .map(|p| fs::path_string(&p))
                .collect();
            app::dispatch_open_paths(handle, paths);
            app::focus_main_window(handle);
        }
        tauri::RunEvent::Exit => {
            use tauri::Manager;
            // Stop all file watchers (their threads would otherwise die with the process).
            if let Some(state) = handle.try_state::<watcher::WatcherState>() {
                state.clear();
            }
        }
        _ => {}
    });
}
