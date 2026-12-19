/**
 * Safety rules for MCP access to the application.
 *
 * `run_command` rule: an agent may run any registered command EXCEPT those
 * that would (a) block on a native dialog or prompt (open/save-as/export
 * pickers, confirmation of unsaved changes), (b) quit the application, or
 * (c) change the MCP server itself. Every refused action has a dedicated,
 * dialog-free tool (open_document, save_document, close_document,
 * export_document, open_folder). Conditional rules apply to commands that are
 * only safe in some states (saving an untitled document asks for a name,
 * closing or reloading a dirty document asks for confirmation). Backstop:
 * `run_command` stops waiting after a few seconds and reports that the
 * command is probably blocked on a dialog. MAINTENANCE: any command whose
 * `run()` reaches `ask()`, `promptText()` or a native picker must be listed
 * in `DENIED` (or get a conditional rule).
 *
 * Settings rule: the `mcp` section (enabled flag, port, token) is neither
 * readable nor writable through MCP. Every other setting is validated against
 * the schema of `defaultSettings` plus the enums and ranges below.
 */
import type { Doc } from "../core/documents.svelte";
import { defaultSettings } from "../core/settings.svelte";
import { fail, isPlainObject } from "./params";

/** Commands that are never allowed, with the tool to use instead. */
const DENIED: Record<string, string> = {
  "app.quit": "quitting the application is not allowed through MCP",
  "app.mcp.toggle": "the MCP server cannot be switched off or on through MCP",
  "file.open": "it opens a file picker; use open_document with a path",
  "file.openFolder": "it opens a folder picker; use open_folder with a path",
  "file.saveAs": "it opens a save dialog; use save_document with a path",
  "insert.image": "it may open a file picker; insert Markdown image syntax with insert_text",
  "edit.goToLine": "it opens a prompt; use go_to_line",
};

export interface DocsView {
  active: Doc | null;
  list: Doc[];
}

/** Null when allowed, else the reason (for the agent). */
export function commandRefusal(id: string, docs?: DocsView): string | null {
  if (id in DENIED) return DENIED[id];
  if (id.startsWith("export.") && id !== "export.dialog") {
    return "it opens a save dialog; use export_document with an output_path";
  }
  if (!docs) return null;
  const { active, list } = docs;
  switch (id) {
    case "file.save":
      return active && !active.path ? "the active document is untitled (a save dialog would open); use save_document with a path" : null;
    case "file.saveAll":
      return list.some((d) => d.dirty && !d.path)
        ? "an untitled document has unsaved changes (a save dialog would open); use save_document with a path"
        : null;
    case "file.close":
    case "file.reload":
      return active?.dirty
        ? "the active document has unsaved changes (a confirmation dialog would open); use save_document or close_document with unsaved"
        : null;
    case "file.closeOthers":
      return list.some((d) => d.dirty && d.id !== active?.id)
        ? "another document has unsaved changes (a confirmation dialog would open); use close_document per document"
        : null;
    case "file.closeAll":
      return list.some((d) => d.dirty)
        ? "a document has unsaved changes (a confirmation dialog would open); use close_document per document"
        : null;
    case "file.closeFolder":
      // Closing the folder closes its documents; the folder is not known here, so any unsaved document blocks.
      return list.some((d) => d.dirty)
        ? "a document has unsaved changes (a confirmation dialog could open); use save_document or close_document per document first"
        : null;
  }
  return null;
}

// --- Settings -----------------------------------------------------------------

const ENUMS: Record<string, readonly string[]> = {
  locale: ["system", "en", "fr"],
  "appearance.theme": ["system", "light", "dark"],
  "editor.autosave": ["off", "afterDelay", "onFocusChange"],
  "editor.imageDrop": ["ask", "link", "copy"],
  "keybindings.preset": ["vscode", "sublime", "jetbrains", "emacs", "vim"],
  "export.pdf.pageSize": ["A4", "A5", "A3", "Letter", "Legal"],
  "layout.viewMode": ["source", "split", "live", "preview"],
  "layout.sidebarPanel": ["files", "outline", "search"],
};

const RANGES: Record<string, { min: number; max: number; integer?: boolean }> = {
  "appearance.zoom": { min: 0.7, max: 1.8 },
  "appearance.contentZoom": { min: 0.5, max: 3 },
  "editor.fontSize": { min: 6, max: 72 },
  "editor.lineHeight": { min: 1, max: 3 },
  "editor.tabSize": { min: 1, max: 16, integer: true },
  "editor.maxLineWidth": { min: 0, max: 1000, integer: true },
  "editor.autosaveDelay": { min: 250, max: 600000, integer: true },
  "preview.fontSize": { min: 8, max: 48 },
  "export.pdf.marginTop": { min: 0, max: 100 },
  "export.pdf.marginRight": { min: 0, max: 100 },
  "export.pdf.marginBottom": { min: 0, max: 100 },
  "export.pdf.marginLeft": { min: 0, max: 100 },
  "layout.sidebarWidth": { min: 120, max: 1000 },
  "layout.splitRatio": { min: 0.1, max: 0.9 },
};

const MAX_STRING: Record<string, number> = { "preview.customCss": 200_000, "editor.imageFolder": 200 };
const DEFAULT_MAX_STRING = 4096;

/** Settings sections never exposed to MCP. */
export const HIDDEN_SECTIONS = ["mcp"] as const;

/**
 * Validate a partial settings object. `themeIds` (when non-empty) restricts
 * the render theme settings to known ids. Throws an `McpToolError`.
 */
export function validateSettingsPatch(patch: unknown, themeIds: string[] = []): void {
  if (!isPlainObject(patch)) fail(`"patch" must be an object, e.g. { "editor": { "fontSize": 16 } }.`);
  for (const hidden of HIDDEN_SECTIONS) {
    if (hidden in patch) fail(`The "${hidden}" settings cannot be read or changed through MCP.`);
  }
  validateNode(patch, defaultSettings as unknown as Record<string, unknown>, "", themeIds);
}

function validateNode(patch: Record<string, unknown>, defaults: Record<string, unknown>, path: string, themeIds: string[]): void {
  for (const [key, value] of Object.entries(patch)) {
    const full = path ? `${path}.${key}` : key;
    if (!Object.hasOwn(defaults, key)) {
      fail(`Unknown setting "${full}". Valid keys here: ${Object.keys(defaults).join(", ")}.`);
    }
    const reference = defaults[key];
    if (full === "keybindings.overrides") {
      validateOverrides(value);
      continue;
    }
    if (isPlainObject(reference)) {
      if (!isPlainObject(value)) fail(`Setting "${full}" must be an object.`);
      validateNode(value, reference, full, themeIds);
      continue;
    }
    validateLeaf(full, value, reference, themeIds);
  }
}

function validateLeaf(full: string, value: unknown, reference: unknown, themeIds: string[]): void {
  if (reference === null) {
    // Nullable string settings (folders, optional theme...).
    if (value !== null && typeof value !== "string") fail(`Setting "${full}" must be a string or null.`);
  } else if (Array.isArray(reference)) {
    if (!Array.isArray(value) || !value.every((v) => typeof v === "string")) fail(`Setting "${full}" must be an array of strings.`);
    if (value.length > 100) fail(`Setting "${full}" has too many entries (maximum 100).`);
  } else if (typeof value !== typeof reference) {
    fail(`Setting "${full}" must be a ${typeof reference}, got ${JSON.stringify(value)}.`);
  }
  if (typeof value === "string") {
    const max = MAX_STRING[full] ?? DEFAULT_MAX_STRING;
    if (value.length > max) fail(`Setting "${full}" is too long (maximum ${max} characters).`);
  }
  const allowed = ENUMS[full];
  if (allowed && !allowed.includes(value as string)) {
    fail(`Setting "${full}" must be one of ${allowed.map((v) => JSON.stringify(v)).join(", ")}.`);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) fail(`Setting "${full}" must be a finite number.`);
    const range = RANGES[full];
    if (range && (value < range.min || value > range.max)) {
      fail(`Setting "${full}" must be between ${range.min} and ${range.max}.`);
    }
    if (range?.integer && !Number.isInteger(value)) fail(`Setting "${full}" must be an integer.`);
  }
  if ((full === "preview.theme" || (full === "export.theme" && value !== null)) && themeIds.length > 0) {
    if (!themeIds.includes(value as string)) {
      fail(`Unknown render theme ${JSON.stringify(value)}. Available: ${themeIds.join(", ")}.`);
    }
  }
}

function validateOverrides(value: unknown): void {
  if (!isPlainObject(value)) fail(`Setting "keybindings.overrides" must be an object mapping command ids to arrays of key sequences.`);
  for (const [command, keys] of Object.entries(value)) {
    if (!Array.isArray(keys) || !keys.every((k) => typeof k === "string" && k.length <= 100)) {
      fail(`Setting "keybindings.overrides.${command}" must be an array of key sequence strings.`);
    }
  }
}

/** Deep-assign a validated patch into the reactive settings object (leaf by leaf, so effects see each change). */
export function applySettingsPatch(target: Record<string, unknown>, patch: Record<string, unknown>, path = ""): void {
  for (const [key, value] of Object.entries(patch)) {
    const full = path ? `${path}.${key}` : key;
    const current = target[key];
    if (full !== "keybindings.overrides" && isPlainObject(value) && isPlainObject(current)) {
      applySettingsPatch(current, value, full);
    } else {
      target[key] = Array.isArray(value) || isPlainObject(value) ? structuredClone(value) : value;
    }
  }
}
