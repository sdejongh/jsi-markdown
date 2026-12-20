import type {
  FileDragEvent,
  AppInfo,
  BackupEntry,
  DirEntry,
  FileStat,
  McpBridgeRequest,
  McpStatus,
  PdfOptions,
  SearchFileResult,
  SearchOptions,
} from "../core/types";

export interface FileFilter {
  name: string;
  /** Extensions without the leading dot. */
  extensions: string[];
}

export interface PandocRequest {
  /** Markdown source to convert. */
  input: string;
  /** Pandoc reader, e.g. `gfm+tex_math_dollars`. */
  from: string;
  /** Pandoc writer, e.g. `latex`, `rst`. */
  to: string;
  /** Absolute output file path. */
  output: string;
  /** Directory used to resolve relative resources (images). */
  resourcePath?: string | null;
  /** Produce a standalone document (`-s`). */
  standalone?: boolean;
  extraArgs?: string[];
}

/**
 * Everything the frontend needs from the host. There are two implementations:
 * `tauri.ts` (the real desktop app) and `browser.ts` (an in-memory fallback so
 * the UI can run in a plain browser during development and in tests).
 *
 * Feature modules must go through `platform()` and never import
 * `@tauri-apps/*` directly.
 */
export interface Platform {
  readonly kind: "tauri" | "browser";

  appInfo(): Promise<AppInfo>;

  // --- File system (absolute paths) ---------------------------------------
  readTextFile(path: string): Promise<string>;
  writeTextFile(path: string, content: string): Promise<void>;
  readBinaryFile(path: string): Promise<Uint8Array>;
  writeBinaryFile(path: string, bytes: Uint8Array): Promise<void>;
  /** One level only; directories first, then files, both sorted case-insensitively. */
  readDir(path: string): Promise<DirEntry[]>;
  stat(path: string): Promise<FileStat>;
  createDir(path: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  /** Moves to the system trash when possible, deletes otherwise. */
  remove(path: string): Promise<void>;
  /** Watch a file or directory. Resolves to an unwatch function. */
  watch(path: string, recursive: boolean, onChange: (paths: string[]) => void): Promise<() => void>;
  searchInFiles(root: string, query: string, options?: SearchOptions): Promise<SearchFileResult[]>;

  // --- Native dialogs ------------------------------------------------------
  pickFiles(options?: { multiple?: boolean; filters?: FileFilter[]; defaultPath?: string }): Promise<string[]>;
  pickFolder(defaultPath?: string): Promise<string | null>;
  pickSavePath(options?: { defaultPath?: string; filters?: FileFilter[]; title?: string }): Promise<string | null>;

  // --- Settings persistence (opaque JSON string) ---------------------------
  loadSettings(): Promise<string | null>;
  saveSettings(json: string): Promise<void>;

  // --- Crash recovery backups (stored next to the settings) -----------------
  /** Every stored backup, in no particular order. Unreadable entries are left out. */
  listBackups(): Promise<BackupEntry[]>;
  /** Create or replace the backup `id` (1 to 64 characters of `[A-Za-z0-9_-]`). */
  writeBackup(id: string, json: string): Promise<void>;
  /** Delete the backup `id`. Resolves when there is no such backup. */
  removeBackup(id: string): Promise<void>;
  /** Delete every backup. */
  clearBackups(): Promise<void>;

  // --- Shell ---------------------------------------------------------------
  openExternal(url: string): Promise<void>;
  revealInFileManager(path: string): Promise<void>;

  // --- Window --------------------------------------------------------------
  setWindowTitle(title: string): Promise<void>;
  /** `handler` resolves to true when the window may close. */
  onCloseRequested(handler: () => Promise<boolean>): Promise<() => void>;
  quit(): Promise<void>;
  /** Files/folders handed to the app after startup (second instance, file manager). */
  onOpenPaths(handler: (paths: string[]) => void): Promise<() => void>;
  /** Files dragged from the operating system over the window, then dropped or taken away. */
  onFileDrag(handler: (event: FileDragEvent) => void): Promise<() => void>;

  /** URL usable in `<img src>` for a local file. */
  fileUrl(path: string): string;

  // --- Export helpers ------------------------------------------------------
  /** Print a complete, self-contained HTML document to a PDF file. */
  printToPdf(html: string, path: string, options: PdfOptions): Promise<void>;
  /** Version string of the locally installed Pandoc, or null when absent. */
  pandocVersion(): Promise<string | null>;
  pandocConvert(request: PandocRequest): Promise<void>;

  // --- MCP server ----------------------------------------------------------
  mcpStart(port: number, token: string): Promise<McpStatus>;
  mcpStop(): Promise<McpStatus>;
  mcpStatus(): Promise<McpStatus>;
  /**
   * Handle requests coming from the MCP server. The value the handler resolves
   * to is sent back as the result; a rejection is sent back as an error.
   */
  onMcpRequest(handler: (request: McpBridgeRequest) => Promise<unknown>): Promise<() => void>;
}
