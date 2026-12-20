/**
 * In-memory platform used when the app runs outside Tauri (Vite dev server in
 * a browser, unit tests). It provides a small virtual file system so the whole
 * UI can be exercised without the desktop shell.
 */
import type { BackupEntry, DirEntry, McpStatus, SearchFileResult } from "../core/types";
import { basename, dirname } from "../core/paths";
import type { Platform } from "./types";

const SAMPLE = `---
title: Welcome to JSI Markdown
author: JSI
---

# Welcome to JSI Markdown

A **fast**, *lightweight* Markdown editor. This is the browser preview with an
in-memory file system.

## Features

- [x] Source, split and live editing modes
- [x] GitHub Flavored Markdown
- [ ] Your next document

> [!NOTE]
> Callouts, footnotes[^1], math and diagrams are supported.

Inline math $e^{i\\pi} + 1 = 0$ and block math:

$$
\\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}
$$

\`\`\`ts
export function greet(name: string): string {
  return \`Hello, \${name}!\`;
}
\`\`\`

| Format | Native |
| ------ | :----: |
| HTML   |   yes  |
| PDF    |   yes  |

\`\`\`mermaid
graph LR
  A[Write] --> B[Preview] --> C[Export]
\`\`\`

[^1]: Like this one.
`;

/** Object URLs of the binary files shown as images. */
const blobUrls = new WeakMap<Uint8Array, string>();

const files = new Map<string, string | Uint8Array>([
  ["/demo/README.md", SAMPLE],
  ["/demo/notes/ideas.md", "# Ideas\n\n- First idea\n- Second idea\n"],
  ["/demo/notes/todo.md", "# Todo\n\n- [ ] Write docs\n- [x] Ship it\n"],
  ["/demo/guide/getting-started.md", "# Getting started\n\nOpen a folder and start writing.\n"],
]);
const dirs = new Set<string>(["/demo", "/demo/notes", "/demo/guide"]);

const SETTINGS_KEY = "jsi-markdown.settings";
const BACKUP_PREFIX = "jsi-markdown.backup.";

function backupKeys(): string[] {
  const storage = globalThis.localStorage;
  const keys: string[] = [];
  for (let i = 0; i < (storage?.length ?? 0); i++) {
    const key = storage?.key(i);
    if (key?.startsWith(BACKUP_PREFIX)) keys.push(key);
  }
  return keys;
}
let untitled = 0;

function childrenOf(path: string): DirEntry[] {
  const prefix = path.replace(/\/+$/, "") + "/";
  const entries = new Map<string, DirEntry>();
  for (const dir of dirs) {
    if (dir.startsWith(prefix) && !dir.slice(prefix.length).includes("/")) {
      entries.set(dir, { name: basename(dir), path: dir, isDir: true });
    }
  }
  for (const file of files.keys()) {
    if (file.startsWith(prefix) && !file.slice(prefix.length).includes("/")) {
      entries.set(file, { name: basename(file), path: file, isDir: false });
    }
  }
  return [...entries.values()].sort(
    (a, b) => Number(b.isDir) - Number(a.isDir) || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
  );
}

function ensureDir(path: string): void {
  let current = path;
  while (current && current !== "/" && !dirs.has(current)) {
    dirs.add(current);
    current = dirname(current);
  }
}

const stopped: McpStatus = { running: false, port: null, url: null, error: null };

export const browserPlatform: Platform = {
  kind: "browser",

  appInfo: async () => ({ version: "1.2.0-browser", platform: "browser", portable: false, initialPaths: [] }),

  async readTextFile(path) {
    const value = files.get(path);
    if (value === undefined) throw new Error(`File not found: ${path}`);
    return typeof value === "string" ? value : new TextDecoder().decode(value);
  },
  async writeTextFile(path, content) {
    ensureDir(dirname(path));
    files.set(path, content);
  },
  async readBinaryFile(path) {
    const value = files.get(path);
    if (value === undefined) throw new Error(`File not found: ${path}`);
    return typeof value === "string" ? new TextEncoder().encode(value) : value;
  },
  async writeBinaryFile(path, bytes) {
    ensureDir(dirname(path));
    files.set(path, bytes);
  },
  readDir: async (path) => childrenOf(path),
  async stat(path) {
    const file = files.get(path);
    if (file !== undefined) {
      return { exists: true, isDir: false, isFile: true, size: file.length, modifiedMs: 0 };
    }
    const isDir = dirs.has(path);
    return { exists: isDir, isDir, isFile: false, size: 0, modifiedMs: 0 };
  },
  async createDir(path) {
    ensureDir(path);
  },
  async rename(from, to) {
    if (files.has(from)) {
      files.set(to, files.get(from)!);
      files.delete(from);
      return;
    }
    if (dirs.has(from)) {
      for (const dir of [...dirs]) {
        if (dir === from || dir.startsWith(from + "/")) {
          dirs.delete(dir);
          dirs.add(to + dir.slice(from.length));
        }
      }
      for (const [file, value] of [...files]) {
        if (file.startsWith(from + "/")) {
          files.delete(file);
          files.set(to + file.slice(from.length), value);
        }
      }
    }
  },
  async remove(path) {
    files.delete(path);
    for (const dir of [...dirs]) if (dir === path || dir.startsWith(path + "/")) dirs.delete(dir);
    for (const file of [...files.keys()]) if (file.startsWith(path + "/")) files.delete(file);
  },
  watch: async () => () => {},
  async searchInFiles(root, query, options) {
    const results: SearchFileResult[] = [];
    if (!query) return results;
    const needle = options?.caseSensitive ? query : query.toLowerCase();
    for (const [path, value] of files) {
      if (!path.startsWith(root) || typeof value !== "string") continue;
      const matches = value.split("\n").flatMap((text, index) => {
        const column = (options?.caseSensitive ? text : text.toLowerCase()).indexOf(needle);
        return column < 0 ? [] : [{ line: index + 1, column, length: query.length, preview: text, previewColumn: column }];
      });
      if (matches.length) results.push({ path, matches });
    }
    return results;
  },

  pickFiles: async () => ["/demo/README.md"],
  pickFolder: async () => "/demo",
  pickSavePath: async (options) => options?.defaultPath ?? `/demo/untitled-${++untitled}.md`,

  loadSettings: async () => globalThis.localStorage?.getItem(SETTINGS_KEY) ?? null,
  async saveSettings(json) {
    globalThis.localStorage?.setItem(SETTINGS_KEY, json);
  },

  async listBackups() {
    const storage = globalThis.localStorage;
    const entries: BackupEntry[] = [];
    for (const key of backupKeys()) {
      const json = storage?.getItem(key);
      if (json != null) entries.push({ id: key.slice(BACKUP_PREFIX.length), json });
    }
    return entries;
  },
  async writeBackup(id, json) {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new Error(`Invalid backup id: ${id}`);
    globalThis.localStorage?.setItem(BACKUP_PREFIX + id, json);
  },
  async removeBackup(id) {
    globalThis.localStorage?.removeItem(BACKUP_PREFIX + id);
  },
  async clearBackups() {
    for (const key of backupKeys()) globalThis.localStorage?.removeItem(key);
  },

  async openExternal(url) {
    globalThis.open?.(url, "_blank", "noopener");
  },
  revealInFileManager: async () => {},

  async setWindowTitle(title) {
    if (typeof document !== "undefined") document.title = title;
  },
  onCloseRequested: async () => () => {},
  quit: async () => {},
  onOpenPaths: async () => () => {},
  // HTML drag and drop stands in for the native one: dropped files are stored in memory
  // under /dropped so the rest of the app can treat them like files on disk.
  async onFileDrag(handler) {
    if (typeof window === "undefined") return () => {};
    const carriesFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;
    const claim = (event: DragEvent) => {
      event.preventDefault();
      event.stopPropagation();
    };
    const over = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      claim(event);
      handler({ type: "over", paths: [], x: event.clientX, y: event.clientY });
    };
    const leave = (event: DragEvent) => {
      if (carriesFiles(event) && event.relatedTarget === null) handler({ type: "leave" });
    };
    const drop = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      claim(event);
      const dropped = [...(event.dataTransfer?.files ?? [])];
      const { clientX: x, clientY: y } = event;
      void Promise.all(
        dropped.map(async (file) => {
          const path = `/dropped/${file.name}`;
          ensureDir("/dropped");
          files.set(path, new Uint8Array(await file.arrayBuffer()));
          return path;
        }),
      ).then((paths) => handler({ type: "drop", paths, x, y }));
    };
    window.addEventListener("dragover", over, true);
    window.addEventListener("dragleave", leave, true);
    window.addEventListener("drop", drop, true);
    return () => {
      window.removeEventListener("dragover", over, true);
      window.removeEventListener("dragleave", leave, true);
      window.removeEventListener("drop", drop, true);
    };
  },

  fileUrl(path) {
    const value = files.get(path);
    if (!(value instanceof Uint8Array) || typeof URL.createObjectURL !== "function") return path;
    let url = blobUrls.get(value);
    if (!url) {
      const type = /\.svg$/i.test(path) ? "image/svg+xml" : "";
      url = URL.createObjectURL(new Blob([value as Uint8Array<ArrayBuffer>], { type }));
      blobUrls.set(value, url);
    }
    return url;
  },

  async printToPdf(html, path) {
    files.set(path, html);
    console.info(`[browser platform] PDF export simulated, HTML stored at ${path}`);
  },
  pandocVersion: async () => null,
  async pandocConvert() {
    throw new Error("Pandoc is not available in the browser preview");
  },

  mcpStart: async () => ({ ...stopped, error: "The MCP server is only available in the desktop app" }),
  mcpStop: async () => stopped,
  mcpStatus: async () => stopped,
  onMcpRequest: async () => () => {},
};

// Debug handle for the browser preview.
if (typeof window !== "undefined") {
  (window as unknown as Record<string, unknown>).__jsiVirtualFs = { files, dirs };
}
