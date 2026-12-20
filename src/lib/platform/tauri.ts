/**
 * Tauri implementation of the platform layer.
 *
 * THIS FILE IS THE IPC CONTRACT with the Rust backend: every `invoke()` name,
 * argument shape, return type and event name below must be implemented
 * exactly by `src-tauri`.
 *
 *   Commands (arguments are camelCase on this side, snake_case in Rust):
 *     app_info() -> AppInfo
 *     fs_read_text({ path }) -> string
 *     fs_write_text({ path, content }) -> void
 *     fs_read_binary({ path }) -> raw bytes (tauri::ipc::Response)
 *     fs_write_binary(raw body = bytes, header "x-path" = encodeURIComponent(path)) -> void
 *     fs_read_dir({ path }) -> DirEntry[]
 *     fs_stat({ path }) -> FileStat
 *     fs_create_dir({ path }) -> void            (recursive)
 *     fs_rename({ from, to }) -> void
 *     fs_remove({ path }) -> void                (trash when possible)
 *     fs_watch({ watchId, path, recursive }) -> void
 *     fs_unwatch({ watchId }) -> void
 *     fs_search({ root, query, options }) -> SearchFileResult[]
 *     settings_load() -> string | null
 *     settings_save({ json }) -> void
 *     backup_list() -> BackupEntry[]             (files of `backups/` next to settings.json)
 *     backup_write({ id, json }) -> void         (id: 1-64 chars of [A-Za-z0-9_-]; atomic)
 *     backup_remove({ id }) -> void              (no error when absent)
 *     backup_clear() -> void
 *     pdf_export({ html, path, options: PdfOptions }) -> void
 *     pandoc_version() -> string | null
 *     pandoc_convert({ request: PandocRequest }) -> void
 *     mcp_start({ port, token }) -> McpStatus
 *     mcp_stop() -> McpStatus
 *     mcp_status() -> McpStatus
 *     mcp_respond({ id, ok, result, error }) -> void
 *
 *   Events emitted by Rust:
 *     "fs://changed"      payload { watchId: string, paths: string[] }
 *     "app://open-paths"  payload string[]
 *     "mcp://request"     payload McpBridgeRequest
 *
 *   Window drag and drop (`dragDropEnabled` in tauri.conf.json) is delivered by `onFileDrag`.
 *   The native position is documented as physical pixels, but GTK and AppKit report it in
 *   logical units; only Windows reports physical client pixels. `onFileDrag` normalises
 *   it to CSS pixels.
 *
 * Errors are returned as plain strings (Rust `Result<T, String>`).
 */
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open, save } from "@tauri-apps/plugin-dialog";
import { openUrl, revealItemInDir } from "@tauri-apps/plugin-opener";
import type { FileDragEvent, McpBridgeRequest } from "../core/types";
import type { Platform } from "./types";

let watchCounter = 0;

export const tauriPlatform: Platform = {
  kind: "tauri",

  appInfo: () => invoke("app_info"),

  readTextFile: (path) => invoke("fs_read_text", { path }),
  writeTextFile: (path, content) => invoke("fs_write_text", { path, content }),
  async readBinaryFile(path) {
    const buffer = await invoke<ArrayBuffer>("fs_read_binary", { path });
    return new Uint8Array(buffer);
  },
  writeBinaryFile: (path, bytes) =>
    invoke("fs_write_binary", bytes, { headers: { "x-path": encodeURIComponent(path) } }),
  readDir: (path) => invoke("fs_read_dir", { path }),
  stat: (path) => invoke("fs_stat", { path }),
  createDir: (path) => invoke("fs_create_dir", { path }),
  rename: (from, to) => invoke("fs_rename", { from, to }),
  remove: (path) => invoke("fs_remove", { path }),

  async watch(path, recursive, onChange) {
    const watchId = `w${++watchCounter}`;
    const unlisten = await listen<{ watchId: string; paths: string[] }>("fs://changed", (event) => {
      if (event.payload.watchId === watchId) onChange(event.payload.paths);
    });
    try {
      await invoke("fs_watch", { watchId, path, recursive });
    } catch (error) {
      unlisten();
      throw error;
    }
    return () => {
      unlisten();
      void invoke("fs_unwatch", { watchId });
    };
  },

  searchInFiles: (root, query, options) => invoke("fs_search", { root, query, options: options ?? {} }),

  async pickFiles(options) {
    const result = await open({
      multiple: options?.multiple ?? true,
      directory: false,
      filters: options?.filters,
      defaultPath: options?.defaultPath,
    });
    if (!result) return [];
    return Array.isArray(result) ? result : [result];
  },
  async pickFolder(defaultPath) {
    const result = await open({ directory: true, multiple: false, defaultPath });
    return typeof result === "string" ? result : null;
  },
  pickSavePath: (options) =>
    save({ defaultPath: options?.defaultPath, filters: options?.filters, title: options?.title }),

  loadSettings: () => invoke("settings_load"),
  saveSettings: (json) => invoke("settings_save", { json }),

  listBackups: () => invoke("backup_list"),
  writeBackup: (id, json) => invoke("backup_write", { id, json }),
  removeBackup: (id) => invoke("backup_remove", { id }),
  clearBackups: () => invoke("backup_clear"),

  openExternal: (url) => openUrl(url),
  revealInFileManager: (path) => revealItemInDir(path),

  setWindowTitle: (title) => getCurrentWindow().setTitle(title),
  async onCloseRequested(handler) {
    const window = getCurrentWindow();
    return window.onCloseRequested(async (event) => {
      event.preventDefault();
      if (await handler()) await window.destroy();
    });
  },
  quit: () => getCurrentWindow().destroy(),
  async onOpenPaths(handler) {
    return listen<string[]>("app://open-paths", (event) => handler(event.payload));
  },
  async onFileDrag(handler) {
    const physical = /Windows/i.test(navigator.userAgent);
    // Only `enter` and `drop` carry the paths: remember them for the `over` events.
    let dragged: string[] = [];
    return getCurrentWindow().onDragDropEvent(({ payload }) => {
      if (payload.type === "leave") {
        dragged = [];
        handler({ type: "leave" });
        return;
      }
      if (payload.type !== "over") dragged = payload.paths;
      const scale = physical ? window.devicePixelRatio || 1 : 1;
      const event: FileDragEvent = {
        type: payload.type === "drop" ? "drop" : "over",
        paths: dragged,
        x: payload.position.x / scale,
        y: payload.position.y / scale,
      };
      if (payload.type === "drop") dragged = [];
      handler(event);
    });
  },

  fileUrl: (path) => convertFileSrc(path),

  printToPdf: (html, path, options) => invoke("pdf_export", { html, path, options }),
  pandocVersion: () => invoke("pandoc_version"),
  pandocConvert: (request) => invoke("pandoc_convert", { request }),

  mcpStart: (port, token) => invoke("mcp_start", { port, token }),
  mcpStop: () => invoke("mcp_stop"),
  mcpStatus: () => invoke("mcp_status"),
  onMcpRequest(handler) {
    return listen<McpBridgeRequest>("mcp://request", async (event) => {
      const { id } = event.payload;
      try {
        const result = await handler(event.payload);
        await invoke("mcp_respond", { id, ok: true, result: result ?? null, error: null });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await invoke("mcp_respond", { id, ok: false, result: null, error: message });
      }
    });
  },
};
