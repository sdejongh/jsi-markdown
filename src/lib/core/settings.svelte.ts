/**
 * User settings: one reactive object, persisted as JSON through the platform
 * layer (config dir, or next to the executable in portable mode).
 *
 * Read with `settings.value.editor.fontSize`, write by assigning
 * (`settings.value.editor.fontSize = 15`): changes are deeply reactive and
 * saved automatically (debounced).
 */
import { platform } from "../platform";
import type { KeymapPreset, PdfOptions, ViewMode } from "./types";

export interface Settings {
  /** UI language. `system` follows the OS locale. */
  locale: "system" | "en" | "fr";
  appearance: {
    theme: "system" | "light" | "dark";
    /** UI scale factor (1 = 100%). */
    zoom: number;
    /** Text scale of the document (editor and preview), on top of their font sizes. */
    contentZoom: number;
  };
  editor: {
    fontFamily: string;
    /** In px. */
    fontSize: number;
    lineHeight: number;
    tabSize: number;
    insertSpaces: boolean;
    wordWrap: boolean;
    lineNumbers: boolean;
    highlightActiveLine: boolean;
    autoCloseBrackets: boolean;
    spellcheck: boolean;
    /** Maximum text width in the live/source editor, in characters (0 = unlimited). */
    maxLineWidth: number;
    autosave: "off" | "afterDelay" | "onFocusChange";
    /** In ms. */
    autosaveDelay: number;
    /** Images dropped on a document: ask, link them where they are, or copy them next to it. */
    imageDrop: "ask" | "link" | "copy";
    /** Folder, relative to the document, that receives copied images. */
    imageFolder: string;
  };
  preview: {
    /** Render theme id (see `$lib/themes`). */
    theme: string;
    /** Extra user CSS appended after the theme. */
    customCss: string;
    /** In px. */
    fontSize: number;
    scrollSync: boolean;
  };
  markdown: {
    math: boolean;
    mermaid: boolean;
    emoji: boolean;
    footnotes: boolean;
    callouts: boolean;
    toc: boolean;
    /** Convert single newlines to <br>. */
    breaks: boolean;
    linkify: boolean;
    typographer: boolean;
  };
  keybindings: {
    preset: KeymapPreset;
    /**
     * User overrides: command id -> list of key sequences replacing the preset
     * defaults for that command (empty list = unbound).
     * Key sequence format: see `$lib/keymaps`.
     */
    overrides: Record<string, string[]>;
  };
  export: {
    pdf: PdfOptions;
    /** Inline images as data URIs in HTML exports. */
    embedImages: boolean;
    /** Render theme used for exports; null = same as the preview. */
    theme: string | null;
    lastDirectory: string | null;
  };
  mcp: {
    enabled: boolean;
    port: number;
    /** Bearer token; generated the first time the server is enabled. */
    token: string;
  };
  layout: {
    viewMode: ViewMode;
    sidebarVisible: boolean;
    sidebarPanel: "files" | "outline" | "search";
    /** In px. */
    sidebarWidth: number;
    /** Editor share of the split view, 0..1. */
    splitRatio: number;
    statusBarVisible: boolean;
    /** Formatting toolbar above the editor. */
    toolbarVisible: boolean;
  };
  workspace: {
    folder: string | null;
    recentFiles: string[];
    recentFolders: string[];
    restoreSession: boolean;
    /** Keep a crash recovery copy of unsaved documents and reopen them after an unexpected exit. */
    recoverUnsaved: boolean;
    session: { paths: string[]; active: string | null };
    /** True once the welcome guide has been opened on first launch. */
    welcomeShown: boolean;
  };
}

export const defaultSettings: Settings = {
  locale: "system",
  appearance: { theme: "system", zoom: 1, contentZoom: 1 },
  editor: {
    fontFamily: "",
    fontSize: 14,
    lineHeight: 1.6,
    tabSize: 2,
    insertSpaces: true,
    wordWrap: true,
    lineNumbers: true,
    highlightActiveLine: true,
    autoCloseBrackets: true,
    spellcheck: false,
    maxLineWidth: 0,
    autosave: "off",
    autosaveDelay: 1500,
    imageDrop: "ask",
    imageFolder: "assets",
  },
  preview: { theme: "github", customCss: "", fontSize: 16, scrollSync: true },
  markdown: {
    math: true,
    mermaid: true,
    emoji: true,
    footnotes: true,
    callouts: true,
    toc: true,
    breaks: false,
    linkify: true,
    typographer: false,
  },
  keybindings: { preset: "vscode", overrides: {} },
  export: {
    pdf: {
      pageSize: "A4",
      landscape: false,
      marginTop: 20,
      marginRight: 18,
      marginBottom: 20,
      marginLeft: 18,
      printBackground: true,
    },
    embedImages: true,
    theme: null,
    lastDirectory: null,
  },
  mcp: { enabled: false, port: 7723, token: "" },
  layout: {
    viewMode: "split",
    sidebarVisible: true,
    sidebarPanel: "files",
    sidebarWidth: 260,
    splitRatio: 0.5,
    statusBarVisible: true,
    toolbarVisible: true,
  },
  workspace: {
    folder: null,
    recentFiles: [],
    recentFolders: [],
    restoreSession: true,
    recoverUnsaved: true,
    session: { paths: [], active: null },
    welcomeShown: false,
  },
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Merge stored settings over the defaults: unknown keys are dropped, missing
 * keys take their default, and values of the wrong type are ignored.
 * Records with arbitrary keys (`keybindings.overrides`) are taken as-is.
 */
export function mergeSettings<T>(defaults: T, stored: unknown, path = ""): T {
  if (!isPlainObject(defaults)) {
    if (stored === undefined) return defaults;
    if (defaults === null) return stored as T;
    return typeof stored === typeof defaults && Array.isArray(stored) === Array.isArray(defaults)
      ? (stored as T)
      : defaults;
  }
  if (!isPlainObject(stored)) return structuredClone(defaults);
  if (path === "keybindings.overrides") return stored as T;
  const result: Record<string, unknown> = {};
  for (const key of Object.keys(defaults)) {
    result[key] = mergeSettings(
      (defaults as Record<string, unknown>)[key],
      stored[key],
      path ? `${path}.${key}` : key,
    );
  }
  return result as T;
}

const SAVE_DEBOUNCE_MS = 400;
const MAX_RECENT = 15;

class SettingsStore {
  value = $state<Settings>(structuredClone(defaultSettings));
  loaded = $state(false);
  #timer: ReturnType<typeof setTimeout> | null = null;
  #stopWatching: (() => void) | null = null;

  /** Load from disk and start auto-saving. Call once at startup. */
  async init(): Promise<void> {
    try {
      const json = await platform().loadSettings();
      if (json) this.value = mergeSettings(defaultSettings, JSON.parse(json));
    } catch (error) {
      console.error("[settings] could not load settings, using defaults", error);
    }
    this.loaded = true;
    this.#stopWatching?.();
    this.#stopWatching = $effect.root(() => {
      let first = true;
      $effect(() => {
        const json = JSON.stringify(this.value);
        if (first) {
          first = false;
          return;
        }
        this.#scheduleSave(json);
      });
    });
  }

  #scheduleSave(json: string): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      this.#timer = null;
      platform()
        .saveSettings(json)
        .catch((error) => console.error("[settings] could not save settings", error));
    }, SAVE_DEBOUNCE_MS);
  }

  /** Write pending changes immediately (call before the window closes). */
  async flush(): Promise<void> {
    if (this.#timer) {
      clearTimeout(this.#timer);
      this.#timer = null;
    }
    await platform().saveSettings(JSON.stringify(this.value));
  }

  /** Restore every setting (or one top-level section) to its default. */
  reset(section?: keyof Settings): void {
    if (section) {
      (this.value as unknown as Record<string, unknown>)[section] = structuredClone(defaultSettings[section]);
    } else {
      this.value = structuredClone(defaultSettings);
    }
  }

  addRecentFile(path: string): void {
    const list = this.value.workspace.recentFiles.filter((p) => p !== path);
    this.value.workspace.recentFiles = [path, ...list].slice(0, MAX_RECENT);
  }

  addRecentFolder(path: string): void {
    const list = this.value.workspace.recentFolders.filter((p) => p !== path);
    this.value.workspace.recentFolders = [path, ...list].slice(0, MAX_RECENT);
  }
}

export const settings = new SettingsStore();
