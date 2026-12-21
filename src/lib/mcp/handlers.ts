/**
 * Bridge handlers: one function per MCP tool (see `tools.json`, shared with
 * the Rust server). Each handler validates its parameters, acts through the
 * core stores, the editor bridge, the command registry and the feature
 * modules, and returns JSON for the agent. Handlers never open a dialog.
 *
 * Conventions for the agent: lines and columns are 1-based, keys are
 * snake_case, `document_id` defaults to the active document. A returned
 * object with a `$text` key is shown as two blocks (metadata, then raw text).
 */
import { tick } from "svelte";
import { getCommand, isCommandEnabled, listCommands, executeCommand, type CommandCategory } from "../core/commands.svelte";
import { documents, type Doc } from "../core/documents.svelte";
import { editorBridge } from "../core/editor-bridge";
import { emit } from "../core/events";
import { basename, dirname, isAbsolute, isMarkdownPath } from "../core/paths";
import { settings } from "../core/settings.svelte";
import type { ExportFormat, PdfOptions, ViewMode } from "../core/types";
import { uiState } from "../core/ui-state.svelte";
import { workspace } from "../core/workspace.svelte";
import { exportDocument, listExportFormats, type ExportOptions } from "../export";
import { t } from "../i18n/index.svelte";
import { extractOutline } from "../markdown";
import { platform } from "../platform";
import { renderThemes } from "../themes";
import {
  fail,
  isPlainObject,
  normalizeEol,
  onlyKeys,
  optBool,
  optEnum,
  optInt,
  optNumber,
  optObject,
  optString,
  reqEnum,
  reqInt,
  reqString,
  type Params,
} from "./params";
import { applySettingsPatch, commandRefusal, HIDDEN_SECTIONS, validateSettingsPatch } from "./policy";

export type BridgeHandler = (params: Params) => unknown | Promise<unknown>;

const VIEW_MODES: ViewMode[] = ["source", "split", "live", "preview"];
const CATEGORIES: CommandCategory[] = ["file", "edit", "format", "insert", "view", "navigate", "export", "app"];
const MAX_TEXT = 50_000_000;
const MAX_PATH = 4096;
const LINE_PREVIEW = 300;

// --- Text helpers ---------------------------------------------------------------

/** Offsets of the start of every line (index 0 = line 1). */
export function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) starts.push(i + 1);
  return starts;
}

function lineEnd(text: string, starts: number[], line: number): number {
  return line < starts.length ? starts[line] - 1 : text.length;
}

function offsetToPosition(starts: number[], offset: number): { line: number; column: number } {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (starts[mid] <= offset) low = mid;
    else high = mid - 1;
  }
  return { line: low + 1, column: offset - starts[low] + 1 };
}

function countOccurrences(text: string, needle: string): number {
  let count = 0;
  for (let i = text.indexOf(needle); i >= 0; i = text.indexOf(needle, i + needle.length)) count++;
  return count;
}

// --- Document helpers -------------------------------------------------------------

function docSummary(doc: Doc): string {
  return `${doc.id} (${doc.name})`;
}

function resolveDoc(params: Params): Doc {
  const id = optString(params, "document_id", { max: 100 });
  if (id !== undefined) {
    const doc = documents.byId(id);
    if (!doc) {
      const open = documents.list.map(docSummary).join(", ") || "none";
      fail(`No open document with id "${id}". Open documents: ${open}.`);
    }
    return doc;
  }
  const active = documents.active;
  if (!active) fail("No document is open. Use open_document or new_document first.");
  return active;
}

function textOf(doc: Doc): string {
  return documents.getText(doc.id);
}

function lineCount(text: string): number {
  return lineStarts(text).length;
}

function docInfo(doc: Doc) {
  return {
    id: doc.id,
    path: doc.path,
    name: doc.name,
    dirty: doc.dirty,
    active: documents.activeId === doc.id,
    lines: lineCount(textOf(doc)),
  };
}

function editorOwns(doc: Doc): boolean {
  return editorBridge()?.read(doc.id) !== undefined;
}

/** Replace `from..to` with `insert` as one undoable change. */
function applyChange(doc: Doc, from: number, to: number, insert: string): void {
  const bridge = editorBridge();
  if (bridge && bridge.read(doc.id) !== undefined) {
    bridge.applyEdits(doc.id, [{ from, to, insert }]);
  } else {
    const text = textOf(doc);
    documents.setText(doc.id, text.slice(0, from) + insert + text.slice(to));
  }
}

/** Turn a whole-text rewrite into the smallest single edit (keeps the editor's cursor and undo tidy). */
function applyRewrite(doc: Doc, before: string, after: string): void {
  if (before === after) return;
  let start = 0;
  const max = Math.min(before.length, after.length);
  while (start < max && before.charCodeAt(start) === after.charCodeAt(start)) start++;
  let endBefore = before.length;
  let endAfter = after.length;
  while (endBefore > start && endAfter > start && before.charCodeAt(endBefore - 1) === after.charCodeAt(endAfter - 1)) {
    endBefore--;
    endAfter--;
  }
  applyChange(doc, start, endBefore, after.slice(start, endAfter));
}

function requireText(params: Params, key: string): string {
  return normalizeEol(reqString(params, key, { max: MAX_TEXT }));
}

async function activate(doc: Doc): Promise<void> {
  if (documents.activeId !== doc.id) {
    documents.setActive(doc.id);
    await tick(); // let the editor switch to the document
  }
}

function lineInRange(line: number, total: number, key: string): void {
  if (line > total) fail(`"${key}" is ${line} but the document has ${total} line${total === 1 ? "" : "s"}.`);
}

// --- File system helpers --------------------------------------------------------------

function requirePath(params: Params, key: string): string {
  const path = reqString(params, key, { max: MAX_PATH, nonEmpty: true });
  return checkPath(path, key);
}

function checkPath(path: string, key: string): string {
  if (!isAbsolute(path)) fail(`"${key}" must be an absolute path, got "${path}".`);
  if (path.includes("\0")) fail(`"${key}" contains a NUL character.`);
  return path;
}

async function requireParentFolder(path: string, key: string): Promise<void> {
  const parent = dirname(path);
  const stat = await platform().stat(parent).catch(() => null);
  if (!stat?.isDir) fail(`The folder of "${key}" does not exist: "${parent}".`);
  const target = await platform().stat(path).catch(() => null);
  if (target?.isDir) fail(`"${path}" is a folder, not a file.`);
}

async function workspaceRoot(params: Params): Promise<string> {
  const given = optString(params, "path", { max: MAX_PATH, nonEmpty: true });
  const root = given !== undefined ? checkPath(given, "path") : workspace.folder;
  if (!root) fail("No workspace folder is open. Pass \"path\" or call open_folder first.");
  const stat = await platform().stat(root).catch(() => null);
  if (!stat?.isDir) fail(`"${root}" is not an existing folder.`);
  return root;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function settingsForAgent(): Record<string, unknown> {
  const copy = JSON.parse(JSON.stringify(settings.value)) as Record<string, unknown>;
  for (const hidden of HIDDEN_SECTIONS) delete copy[hidden];
  return copy;
}

// --- Handlers ---------------------------------------------------------------------

export interface HandlerOptions {
  /**
   * `run_command` gives up after this delay: a command still running is most
   * likely waiting for a dialog the user must answer (backstop for commands of
   * other modules that prompt and are not in the policy's deny list).
   */
  commandTimeoutMs?: number;
}

export function createHandlers(options: HandlerOptions = {}): Record<string, BridgeHandler> {
  const commandTimeoutMs = options.commandTimeoutMs ?? 5000;
  return {
    get_app_state(params) {
      onlyKeys(params, []);
      return {
        documents: documents.list.map(docInfo),
        active_document_id: documents.activeId,
        view_mode: settings.value.layout.viewMode,
        workspace_folder: workspace.folder,
        render_theme: settings.value.preview.theme,
        export_theme: settings.value.export.theme,
        ui_theme: { setting: settings.value.appearance.theme, effective: uiState.resolvedTheme },
      };
    },

    list_documents(params) {
      onlyKeys(params, []);
      return documents.list.map(docInfo);
    },

    async open_document(params) {
      onlyKeys(params, ["path"]);
      const path = requirePath(params, "path");
      const stat = await platform().stat(path).catch((error) => fail(`Cannot access "${path}": ${errorText(error)}`));
      if (!stat.exists) fail(`File not found: "${path}".`);
      if (stat.isDir) fail(`"${path}" is a folder; use open_folder to show it in the sidebar.`);
      const doc = await documents.open(path);
      if (!doc) fail(`Could not open "${path}" (it may not be a text file).`);
      return docInfo(doc);
    },

    new_document(params) {
      onlyKeys(params, ["content", "name"]);
      const content = normalizeEol(optString(params, "content", { max: MAX_TEXT }) ?? "");
      const name = optString(params, "name", { max: 200, nonEmpty: true });
      if (name !== undefined && /[\\/]/.test(name)) fail(`"name" is a tab name, not a path: it must not contain / or \\.`);
      return docInfo(documents.create(content, name));
    },

    async activate_document(params) {
      onlyKeys(params, ["document_id"]);
      reqString(params, "document_id");
      const doc = resolveDoc(params);
      await activate(doc);
      return docInfo(doc);
    },

    async close_document(params) {
      onlyKeys(params, ["document_id", "unsaved"]);
      const doc = resolveDoc(params);
      const unsaved = optEnum(params, "unsaved", ["save", "discard"] as const);
      if (doc.dirty) {
        if (!unsaved) {
          fail(`"${doc.name}" has unsaved changes. Call close_document again with unsaved: "save" or "discard".`);
        }
        if (unsaved === "save") {
          if (!doc.path) fail(`"${doc.name}" was never saved: call save_document with a path first, or use unsaved: "discard".`);
          if (!(await documents.save(doc.id))) fail(`Saving "${doc.name}" failed; the document was not closed.`);
        }
      }
      await documents.close(doc.id, { force: true });
      return { closed: doc.id, active_document_id: documents.activeId };
    },

    async save_document(params) {
      onlyKeys(params, ["document_id", "path"]);
      const doc = resolveDoc(params);
      const given = optString(params, "path", { max: MAX_PATH, nonEmpty: true });
      if (given === undefined) {
        if (!doc.path) fail(`"${doc.name}" is untitled: pass "path" (absolute, e.g. ending in .md) to choose where to save it.`);
        if (!(await documents.save(doc.id))) fail(`Could not write "${doc.path}".`);
        return docInfo(doc);
      }
      const path = checkPath(given, "path");
      await requireParentFolder(path, "path");
      const other = documents.byPath(path);
      if (other && other.id !== doc.id && other.dirty) {
        fail(`"${path}" is open in another tab (${other.id}) with unsaved changes; close it first.`);
      }
      if (!(await documents.saveTo(doc.id, path))) fail(`Could not write "${path}".`);
      return docInfo(doc);
    },

    read_document(params) {
      onlyKeys(params, ["document_id", "start_line", "end_line", "line_numbers"]);
      const doc = resolveDoc(params);
      const text = textOf(doc);
      const starts = lineStarts(text);
      const total = starts.length;
      const start = optInt(params, "start_line", { min: 1 }) ?? 1;
      const requestedEnd = optInt(params, "end_line", { min: 1 });
      lineInRange(start, total, "start_line");
      const end = Math.min(requestedEnd ?? total, total);
      if (end < start) fail(`"end_line" (${end}) is before "start_line" (${start}).`);
      let slice = text.slice(starts[start - 1], lineEnd(text, starts, end));
      if (optBool(params, "line_numbers")) {
        slice = slice
          .split("\n")
          .map((line, index) => `${start + index}\t${line}`)
          .join("\n");
      }
      return {
        document_id: doc.id,
        name: doc.name,
        path: doc.path,
        dirty: doc.dirty,
        total_lines: total,
        start_line: start,
        end_line: end,
        $text: slice,
      };
    },

    get_outline(params) {
      onlyKeys(params, ["document_id"]);
      const doc = resolveDoc(params);
      return extractOutline(textOf(doc)).map((item) => ({
        level: item.level,
        text: item.text,
        line: item.line + 1,
        anchor: item.id,
      }));
    },

    search_document(params) {
      onlyKeys(params, ["document_id", "query", "regex", "case_sensitive", "max_results"]);
      const doc = resolveDoc(params);
      const query = reqString(params, "query", { nonEmpty: true, max: 10_000 });
      const useRegex = optBool(params, "regex") ?? false;
      const caseSensitive = optBool(params, "case_sensitive") ?? false;
      const max = optInt(params, "max_results", { min: 1, max: 5000 }) ?? 200;
      let pattern: RegExp;
      try {
        const source = useRegex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        pattern = new RegExp(source, caseSensitive ? "g" : "gi");
      } catch (error) {
        fail(`Invalid regular expression: ${errorText(error)}`);
      }
      const matches: { line: number; column: number; text: string; line_text: string }[] = [];
      let total = 0;
      const scanLimit = Math.max(max, 10_000);
      const lines = textOf(doc).split("\n");
      outer: for (let index = 0; index < lines.length; index++) {
        const line = lines[index];
        pattern.lastIndex = 0;
        for (let match = pattern.exec(line); match; match = pattern.exec(line)) {
          if (match[0].length === 0) pattern.lastIndex++; // avoid looping on empty matches
          total++;
          if (matches.length < max) {
            matches.push({
              line: index + 1,
              column: match.index + 1,
              text: match[0],
              line_text: line.length > LINE_PREVIEW ? `${line.slice(0, LINE_PREVIEW)}…` : line,
            });
          }
          if (total >= scanLimit) break outer;
        }
      }
      return { total, truncated: total > matches.length, matches };
    },

    get_selection(params) {
      onlyKeys(params, ["document_id"]);
      const doc = resolveDoc(params);
      const selection = editorBridge()?.getSelection(doc.id) ?? null;
      if (!selection) fail("The editor has no selection for this document yet (it was never shown). Activate it first.");
      const starts = lineStarts(textOf(doc));
      const from = Math.min(selection.from, selection.to);
      const to = Math.max(selection.from, selection.to);
      return {
        document_id: doc.id,
        text: selection.text,
        empty: from === to,
        start: offsetToPosition(starts, from),
        end: offsetToPosition(starts, to),
      };
    },

    write_document(params) {
      onlyKeys(params, ["document_id", "content"]);
      const doc = resolveDoc(params);
      const content = requireText(params, "content");
      if (editorOwns(doc)) applyRewrite(doc, textOf(doc), content);
      else documents.setText(doc.id, content);
      return { document_id: doc.id, total_lines: lineCount(content), dirty: doc.dirty };
    },

    edit_document(params) {
      onlyKeys(params, ["document_id", "edits"]);
      const doc = resolveDoc(params);
      const edits = params.edits;
      if (!Array.isArray(edits) || edits.length === 0) fail(`"edits" must be a non-empty array of { old_text, new_text, replace_all? }.`);
      if (edits.length > 100) fail(`Too many edits (${edits.length}); the maximum is 100 per call.`);
      const before = textOf(doc);
      let text = before;
      const replacements: number[] = [];
      edits.forEach((edit, index) => {
        const where = `edits[${index}]`;
        if (!isPlainObject(edit)) fail(`${where} must be an object { old_text, new_text, replace_all? }.`);
        onlyKeys(edit, ["old_text", "new_text", "replace_all"], `key in ${where}`);
        const oldText = normalizeEol(reqString(edit, "old_text", { nonEmpty: true, max: MAX_TEXT }));
        const newText = normalizeEol(reqString(edit, "new_text", { max: MAX_TEXT }));
        const all = optBool(edit, "replace_all") ?? false;
        const count = countOccurrences(text, oldText);
        if (count === 0) {
          fail(
            `${where}: old_text was not found${index > 0 ? " (after applying the previous edits)" : ""}. ` +
              "It must match exactly, including whitespace and line breaks; use read_document to see the current text. Nothing was changed.",
          );
        }
        if (count > 1 && !all) {
          fail(`${where}: old_text occurs ${count} times. Include more surrounding text to make it unique, or set replace_all: true. Nothing was changed.`);
        }
        if (all) {
          text = text.split(oldText).join(newText);
        } else {
          const at = text.indexOf(oldText);
          text = text.slice(0, at) + newText + text.slice(at + oldText.length);
        }
        replacements.push(count);
      });
      applyRewrite(doc, before, text);
      return { document_id: doc.id, replacements, total_lines: lineCount(text) };
    },

    replace_lines(params) {
      onlyKeys(params, ["document_id", "start_line", "end_line", "text"]);
      const doc = resolveDoc(params);
      const startLine = reqInt(params, "start_line", { min: 1 });
      const endLine = reqInt(params, "end_line", { min: 1 });
      const insert = requireText(params, "text");
      const text = textOf(doc);
      const starts = lineStarts(text);
      const total = starts.length;
      lineInRange(startLine, total, "start_line");
      lineInRange(endLine, total, "end_line");
      if (endLine < startLine) fail(`"end_line" (${endLine}) is before "start_line" (${startLine}).`);
      let from = starts[startLine - 1];
      let to = lineEnd(text, starts, endLine);
      if (insert === "") {
        // Delete the lines themselves, not just their content.
        if (endLine < total) to = starts[endLine];
        else if (startLine > 1) from = starts[startLine - 1] - 1;
      }
      applyChange(doc, from, to, insert);
      return { document_id: doc.id, total_lines: lineCount(textOf(doc)) };
    },

    async insert_text(params) {
      onlyKeys(params, ["document_id", "text", "position"]);
      const doc = resolveDoc(params);
      let insert = requireText(params, "text");
      const position = params.position ?? "cursor";
      const text = textOf(doc);
      if (position === "cursor") {
        const bridge = editorBridge();
        const selection = bridge?.getSelection(doc.id) ?? null;
        if (!bridge || !selection || !editorOwns(doc)) {
          fail(`The editor has no cursor for "${doc.name}" yet (it was never shown). Use position "start", "end" or { "line": N }.`);
        }
        applyChange(doc, Math.min(selection.from, selection.to), Math.max(selection.from, selection.to), insert);
      } else if (position === "start") {
        applyChange(doc, 0, 0, insert);
      } else if (position === "end") {
        applyChange(doc, text.length, text.length, insert);
      } else if (isPlainObject(position)) {
        onlyKeys(position, ["line"], "key in position");
        const starts = lineStarts(text);
        const line = reqInt(position, "line", { min: 1, max: starts.length + 1 });
        let offset: number;
        if (line <= starts.length) {
          offset = starts[line - 1];
        } else {
          offset = text.length;
          if (text.length > 0 && !text.endsWith("\n")) insert = `\n${insert}`;
        }
        applyChange(doc, offset, offset, insert);
      } else {
        fail(`"position" must be "cursor", "start", "end" or { "line": N }, got ${JSON.stringify(position)}.`);
      }
      return { document_id: doc.id, total_lines: lineCount(textOf(doc)) };
    },

    async set_selection(params) {
      onlyKeys(params, ["document_id", "start_line", "start_column", "end_line", "end_column"]);
      const doc = resolveDoc(params);
      const text = textOf(doc);
      const starts = lineStarts(text);
      const startLine = reqInt(params, "start_line", { min: 1 });
      const startColumn = optInt(params, "start_column", { min: 1 }) ?? 1;
      const endLineParam = optInt(params, "end_line", { min: 1 });
      const endLine = endLineParam ?? startLine;
      const endColumn = optInt(params, "end_column", { min: 1 }) ?? (endLineParam === undefined ? startColumn : 1);
      lineInRange(startLine, starts.length, "start_line");
      lineInRange(endLine, starts.length, "end_line");
      const toOffset = (line: number, column: number, key: string) => {
        const length = lineEnd(text, starts, line) - starts[line - 1];
        if (column > length + 1) fail(`"${key}" is ${column} but line ${line} has ${length} characters (maximum column ${length + 1}).`);
        return starts[line - 1] + column - 1;
      };
      const from = toOffset(startLine, startColumn, "start_column");
      const to = toOffset(endLine, endColumn, "end_column");
      const bridge = editorBridge();
      if (!bridge) fail("The editor is not ready.");
      await activate(doc);
      bridge.setSelection(from, to, doc.id);
      return { document_id: doc.id, start: offsetToPosition(starts, Math.min(from, to)), end: offsetToPosition(starts, Math.max(from, to)) };
    },

    async go_to_line(params) {
      onlyKeys(params, ["document_id", "line"]);
      const doc = resolveDoc(params);
      const starts = lineStarts(textOf(doc));
      const line = reqInt(params, "line", { min: 1 });
      lineInRange(line, starts.length, "line");
      const bridge = editorBridge();
      if (!bridge) fail("The editor is not ready.");
      await activate(doc);
      bridge.setSelection(starts[line - 1], starts[line - 1], doc.id);
      // The editor is hidden in reading mode: the preview has to follow by itself.
      emit("preview:reveal", { docId: doc.id, line: line - 1 });
      return { document_id: doc.id, line };
    },

    set_view_mode(params) {
      onlyKeys(params, ["mode"]);
      settings.value.layout.viewMode = reqEnum(params, "mode", VIEW_MODES);
      return { view_mode: settings.value.layout.viewMode };
    },

    list_render_themes(params) {
      onlyKeys(params, []);
      return renderThemes.map((theme) => ({
        id: theme.id,
        name: theme.name,
        description: t(theme.description),
        scheme: theme.scheme,
        active: settings.value.preview.theme === theme.id,
      }));
    },

    set_render_theme(params) {
      onlyKeys(params, ["theme"]);
      const ids = renderThemes.map((theme) => theme.id);
      const theme = reqEnum(params, "theme", ids);
      settings.value.preview.theme = theme;
      return { render_theme: theme };
    },

    set_ui_theme(params) {
      onlyKeys(params, ["theme"]);
      settings.value.appearance.theme = reqEnum(params, "theme", ["system", "light", "dark"] as const);
      return { ui_theme: settings.value.appearance.theme };
    },

    async list_export_formats(params) {
      onlyKeys(params, []);
      return await listExportFormats();
    },

    async export_document(params) {
      onlyKeys(params, ["document_id", "format", "output_path", "options"]);
      const doc = resolveDoc(params);
      const format = reqString(params, "format", { nonEmpty: true, max: 100 });
      const formats = await listExportFormats();
      const info = formats.find((f) => f.id === format);
      if (!info) fail(`Unknown export format "${format}". Available: ${formats.map((f) => f.id).join(", ") || "none"}.`);
      const outputPath = requirePath(params, "output_path");
      await requireParentFolder(outputPath, "output_path");
      const options: ExportOptions = {};
      const given = optObject(params, "options");
      if (given) {
        onlyKeys(given, ["theme", "title", "embed_images", "pdf"], "key in options");
        const theme = optString(given, "theme", { max: 100 });
        if (theme !== undefined) {
          const ids = renderThemes.map((th) => th.id);
          if (ids.length && !ids.includes(theme)) fail(`Unknown render theme "${theme}". Available: ${ids.join(", ")}.`);
          options.theme = theme;
        }
        const title = optString(given, "title", { max: 500 });
        if (title !== undefined) options.title = title;
        const embed = optBool(given, "embed_images");
        if (embed !== undefined) options.embedImages = embed;
        const pdf = optObject(given, "pdf");
        if (pdf) {
          onlyKeys(pdf, ["page_size", "landscape", "margin_top", "margin_right", "margin_bottom", "margin_left", "print_background"], "key in options.pdf");
          const page: Partial<PdfOptions> = {};
          const size = optEnum(pdf, "page_size", ["A4", "A5", "A3", "Letter", "Legal"] as const);
          if (size) page.pageSize = size;
          const landscape = optBool(pdf, "landscape");
          if (landscape !== undefined) page.landscape = landscape;
          const background = optBool(pdf, "print_background");
          if (background !== undefined) page.printBackground = background;
          const margins = { margin_top: "marginTop", margin_right: "marginRight", margin_bottom: "marginBottom", margin_left: "marginLeft" } as const;
          for (const [key, target] of Object.entries(margins)) {
            const value = optNumber(pdf, key, { min: 0, max: 100 });
            if (value !== undefined) page[target] = value;
          }
          options.pdf = page;
        }
      }
      try {
        await exportDocument(doc.id, info.id as ExportFormat, outputPath, options);
      } catch (error) {
        fail(`Export failed: ${errorText(error)}`);
      }
      return { document_id: doc.id, format: info.id, output_path: outputPath };
    },

    async open_folder(params) {
      onlyKeys(params, ["path"]);
      const path = requirePath(params, "path");
      const stat = await platform().stat(path).catch(() => null);
      if (!stat?.isDir) fail(`"${path}" is not an existing folder.`);
      if (!(await workspace.openFolder(path))) fail(`Could not open the folder "${path}".`);
      return { workspace_folder: workspace.folder };
    },

    async list_workspace_files(params) {
      onlyKeys(params, ["path", "recursive", "markdown_only", "max_entries"]);
      const root = await workspaceRoot(params);
      const recursive = optBool(params, "recursive") ?? false;
      const markdownOnly = optBool(params, "markdown_only") ?? false;
      const max = optInt(params, "max_entries", { min: 1, max: 10_000 }) ?? 1000;
      const entries: { path: string; name: string; is_dir: boolean }[] = [];
      let truncated = false;
      const queue = [root];
      while (queue.length > 0 && !truncated) {
        const dir = queue.shift()!;
        let children;
        try {
          children = await platform().readDir(dir);
        } catch (error) {
          if (dir === root) fail(`Cannot read "${root}": ${errorText(error)}`);
          continue;
        }
        for (const child of children) {
          if (recursive && (child.name.startsWith(".") || child.name === "node_modules")) continue;
          if (child.isDir && recursive) queue.push(child.path);
          const listed = child.isDir ? !(recursive && markdownOnly) : !markdownOnly || isMarkdownPath(child.path);
          if (!listed) continue;
          if (entries.length >= max) {
            truncated = true;
            break;
          }
          entries.push({ path: child.path, name: child.name, is_dir: child.isDir });
        }
      }
      return { root, entries, truncated };
    },

    async search_workspace(params) {
      onlyKeys(params, ["path", "query", "regex", "case_sensitive", "whole_word", "max_results"]);
      const query = reqString(params, "query", { nonEmpty: true, max: 10_000 });
      const root = await workspaceRoot(params);
      const options = {
        regex: optBool(params, "regex") ?? false,
        caseSensitive: optBool(params, "case_sensitive") ?? false,
        wholeWord: optBool(params, "whole_word") ?? false,
        maxResults: optInt(params, "max_results", { min: 1, max: 5000 }) ?? 500,
      };
      let results;
      try {
        results = await platform().searchInFiles(root, query, options);
      } catch (error) {
        fail(`Search failed: ${errorText(error)}`);
      }
      let total = 0;
      const mapped = results.map((file) => ({
        path: file.path,
        name: basename(file.path),
        matches: file.matches.map((match) => {
          total++;
          return { line: match.line, column: match.column + 1, text: match.preview };
        }),
      }));
      return { root, total, results: mapped };
    },

    list_commands(params) {
      onlyKeys(params, ["category"]);
      const category = optEnum(params, "category", CATEGORIES);
      return listCommands()
        .filter((command) => !category || command.category === category)
        .map((command) => ({
          id: command.id,
          title: t(command.title),
          category: command.category,
          enabled: isCommandEnabled(command.id),
          allowed: commandRefusal(command.id) === null,
        }));
    },

    async run_command(params) {
      onlyKeys(params, ["id", "args"]);
      const id = reqString(params, "id", { nonEmpty: true, max: 200 });
      const command = getCommand(id);
      if (!command) fail(`Unknown command "${id}". Use list_commands to see the available ids.`);
      const refusal = commandRefusal(id, { active: documents.active, list: documents.list });
      if (refusal) fail(`Command "${id}" is not allowed through MCP: ${refusal}.`);
      if (!isCommandEnabled(id)) fail(`Command "${id}" is currently disabled (for example, it needs an open document).`);
      let handled: boolean | "timeout";
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        handled = await Promise.race([
          executeCommand(id, params.args),
          new Promise<"timeout">((resolve) => (timer = setTimeout(() => resolve("timeout"), commandTimeoutMs))),
        ]);
      } catch (error) {
        fail(`Command "${id}" failed: ${errorText(error)}`);
      } finally {
        clearTimeout(timer);
      }
      if (handled === "timeout") {
        fail(
          `Command "${id}" is still running after ${commandTimeoutMs / 1000} s: it is probably waiting for a dialog in the application window. ` +
            "It was not cancelled; prefer the dedicated tools, which never open dialogs.",
        );
      }
      if (!handled) fail(`Command "${id}" did not apply in the current context (e.g. the editor does not have focus or nothing is selected).`);
      return { ran: id, active_document_id: documents.activeId };
    },

    get_settings(params) {
      onlyKeys(params, []);
      return settingsForAgent();
    },

    update_settings(params) {
      onlyKeys(params, ["patch"]);
      const patch = params.patch;
      validateSettingsPatch(patch, renderThemes.map((theme) => theme.id));
      applySettingsPatch(settings.value as unknown as Record<string, unknown>, patch as Record<string, unknown>);
      return settingsForAgent();
    },
  };
}
