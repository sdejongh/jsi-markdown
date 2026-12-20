/** Shared types used across modules. Keep this file dependency-free. */

/** How the active document is displayed. */
export type ViewMode = "source" | "split" | "live" | "preview";

export type KeymapPreset = "vscode" | "sublime" | "jetbrains" | "emacs" | "vim";

/** Native formats, plus `pandoc:<writer>` for formats delegated to a local Pandoc install. */
export type ExportFormat = "html" | "pdf" | "docx" | "odt" | "epub" | `pandoc:${string}`;

/** A range in a document, as UTF-16 code unit offsets (the same unit CodeMirror uses). */
export interface TextRange {
  from: number;
  to: number;
}

export interface TextEdit extends TextRange {
  insert: string;
}

export interface CursorInfo {
  /** 1-based line of the main cursor. */
  line: number;
  /** 1-based column of the main cursor. */
  column: number;
  /** Offset of the main cursor. */
  offset: number;
  /** Number of selected characters across all selections. */
  selectionLength: number;
  /** Number of cursors/selections. */
  selections: number;
}

export interface SelectionInfo extends TextRange {
  text: string;
  /** 1-based line/column of the selection head. */
  line: number;
  column: number;
}

export interface OutlineItem {
  /** Heading level, 1-6. */
  level: number;
  text: string;
  /** 0-based source line of the heading. */
  line: number;
  /** Slug used as the heading anchor in the rendered output. */
  id: string;
}

export interface DirEntry {
  name: string;
  path: string;
  isDir: boolean;
}

export interface FileStat {
  exists: boolean;
  isDir: boolean;
  isFile: boolean;
  size: number;
  /** Last modification time, ms since epoch (0 if unknown). */
  modifiedMs: number;
}

export interface SearchOptions {
  caseSensitive?: boolean;
  wholeWord?: boolean;
  regex?: boolean;
  /** Maximum number of matches overall (default 2000). */
  maxResults?: number;
}

export interface SearchMatch {
  /** 1-based line number. */
  line: number;
  /** 0-based UTF-16 column of the match start within the line. */
  column: number;
  /** Match length in UTF-16 code units. */
  length: number;
  /** The line text, shortened around the match by the backend when the line is long. */
  preview: string;
  /** UTF-16 offset of the match start within `preview` (equals `column` unless shortened). */
  previewColumn: number;
}

export interface SearchFileResult {
  path: string;
  matches: SearchMatch[];
}

export interface PdfOptions {
  pageSize: "A4" | "A5" | "A3" | "Letter" | "Legal";
  landscape: boolean;
  /** Margins in millimetres. */
  marginTop: number;
  marginRight: number;
  marginBottom: number;
  marginLeft: number;
  printBackground: boolean;
  /**
   * `#rrggbb` painted over the whole sheet, margins included (theme background).
   * Set by the exporter, not a user setting.
   */
  background?: string;
}

export interface McpStatus {
  running: boolean;
  port: number | null;
  /** Full endpoint URL, e.g. http://127.0.0.1:7723/mcp */
  url: string | null;
  error: string | null;
  /** Executable to launch with `--mcp-stdio` (desktop app only). */
  executablePath?: string | null;
}

/** A request sent by the Rust MCP server to the webview. */
export interface McpBridgeRequest {
  id: string;
  method: string;
  params: Record<string, unknown>;
}

/**
 * Files dragged from the operating system over the window. `x` and `y` are CSS pixels
 * relative to the viewport. `paths` may be empty in an `over` event when the host
 * cannot tell what is being dragged before the drop.
 */
export type FileDragEvent =
  | { type: "over"; paths: string[]; x: number; y: number }
  | { type: "drop"; paths: string[]; x: number; y: number }
  | { type: "leave" };

/**
 * Crash recovery copy of one unsaved document, as stored by the host. The frontend
 * owns the schema of `json` (see `core/recovery.svelte.ts`); the host only stores it.
 */
export interface BackupEntry {
  /** 1 to 64 characters of `[A-Za-z0-9_-]`. */
  id: string;
  json: string;
}

export interface AppInfo {
  version: string;
  platform: "linux" | "windows" | "macos" | "browser";
  /** True when settings live next to the executable (portable mode). */
  portable: boolean;
  /** Paths passed on the command line at startup. */
  initialPaths: string[];
  /** Version of the Tauri framework (desktop app only). */
  tauriVersion?: string;
  /** Version of the system webview that renders the interface, when known. */
  webviewVersion?: string | null;
}
