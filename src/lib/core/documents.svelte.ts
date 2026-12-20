/**
 * Open documents (tabs).
 *
 * The text of a document is owned by the editor module once it has created an
 * editor state for it (see `editor-bridge.ts`); before that it is held here.
 * Always use `documents.getText(id)` / `documents.setText(id, text)`.
 */
import { t } from "../i18n/index.svelte";
import { platform } from "../platform";
import { ask, notify } from "./dialogs";
import { editorBridge } from "./editor-bridge";
import { emit } from "./events";
import { basename, dirname, isInsideDir, joinPath } from "./paths";
import { diffLines, type TextDiff } from "./text-diff";
import { settings } from "./settings.svelte";

export interface Doc {
  readonly id: string;
  /** Absolute path, or null for a document never saved. */
  path: string | null;
  /** Display name (file name, or "Untitled-1"). */
  name: string;
  dirty: boolean;
  /** Incremented on every content change. Depend on it to react to edits. */
  version: number;
  /** Line ending used when saving. In memory, text always uses "\n". */
  eol: "\n" | "\r\n";
  /** The file changed on disk while the document had unsaved changes. */
  externallyModified: boolean;
}

function normalizeEol(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

function detectEol(text: string): "\n" | "\r\n" {
  const index = text.indexOf("\n");
  return index > 0 && text[index - 1] === "\r" ? "\r\n" : "\n";
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

class DocumentsStore {
  list = $state<Doc[]>([]);
  activeId = $state<string | null>(null);

  /** Text of documents for which the editor has not created a state yet. */
  #pendingText = new Map<string, string>();
  #unwatch = new Map<string, () => void>();
  /** Recovered documents whose file was gone: there is nothing to watch until they are saved. */
  #missingFile = new Set<string>();
  #closedPaths: string[] = [];
  #idCounter = 0;
  #untitledCounter = 0;

  get active(): Doc | null {
    return this.list.find((doc) => doc.id === this.activeId) ?? null;
  }

  byId(id: string | null | undefined): Doc | null {
    return id ? (this.list.find((doc) => doc.id === id) ?? null) : null;
  }

  byPath(path: string): Doc | null {
    return this.list.find((doc) => doc.path === path) ?? null;
  }

  // --- Text ----------------------------------------------------------------

  /** Current text of a document ("\n" line endings). */
  getText(id: string): string {
    return editorBridge()?.read(id) ?? this.#pendingText.get(id) ?? "";
  }

  /**
   * Called by the editor module when it creates its state for a document:
   * returns the initial text and hands ownership over to the editor.
   */
  takeInitialText(id: string): string {
    const text = this.#pendingText.get(id) ?? "";
    this.#pendingText.delete(id);
    return text;
  }

  /** Replace the whole text of a document (undoable when the editor owns it). */
  setText(id: string, text: string): void {
    const doc = this.byId(id);
    if (!doc) return;
    const normalized = normalizeEol(text);
    const bridge = editorBridge();
    if (bridge && bridge.read(id) !== undefined) {
      bridge.write(id, normalized); // the editor reports the change through markChanged()
    } else {
      this.#pendingText.set(id, normalized);
      this.markChanged(id);
    }
  }

  /** Called by the editor module after every content change. */
  markChanged(id: string): void {
    const doc = this.byId(id);
    if (!doc) return;
    doc.version++;
    doc.dirty = true;
  }

  // --- Opening ---------------------------------------------------------------

  /** Create a new untitled document and activate it. */
  create(content = "", name?: string): Doc {
    const doc: Doc = {
      id: `doc-${++this.#idCounter}`,
      path: null,
      name: name ?? `${t("core.untitled")}-${++this.#untitledCounter}`,
      dirty: false,
      version: 0,
      eol: "\n",
      externallyModified: false,
    };
    this.#pendingText.set(doc.id, normalizeEol(content));
    this.list.push(doc);
    this.activeId = doc.id;
    emit("document:opened", { docId: doc.id });
    // Return the reactive proxy, not the raw object.
    return this.byId(doc.id)!;
  }

  /** Open a file (or focus its tab when already open). Returns null on failure. */
  async open(path: string, options: { activate?: boolean } = {}): Promise<Doc | null> {
    const activate = options.activate ?? true;
    const existing = this.byPath(path);
    if (existing) {
      if (activate) this.activeId = existing.id;
      return existing;
    }
    let raw: string;
    try {
      raw = await platform().readTextFile(path);
    } catch (error) {
      notify("error", t("core.error.open", { name: basename(path) }), errorMessage(error));
      return null;
    }
    // A pristine untitled tab is replaced by the opened file, like most editors do.
    const active = this.active;
    const replace = activate && active && !active.path && !active.dirty && this.getText(active.id) === "";

    const doc: Doc = {
      id: `doc-${++this.#idCounter}`,
      path,
      name: basename(path),
      dirty: false,
      version: 0,
      eol: detectEol(raw),
      externallyModified: false,
    };
    this.#pendingText.set(doc.id, normalizeEol(raw));
    this.list.push(doc);
    if (activate || !this.activeId) this.activeId = doc.id;
    if (replace && active) this.#drop(active.id);
    settings.addRecentFile(path);
    void this.#watch(doc.id, path);
    emit("document:opened", { docId: doc.id });
    return this.byId(doc.id);
  }

  /**
   * Reopen unsaved changes recovered after an unexpected exit, without activating
   * the tab. When a tab already shows `path` its text is replaced; otherwise a new
   * document is created that keeps `path` and `name` even when the file no longer
   * exists (saving recreates it). The document is left dirty.
   */
  recover(
    record: { path: string | null; name: string; eol: "\n" | "\r\n"; text: string },
    options: { externallyModified?: boolean; fileExists?: boolean } = {},
  ): Doc {
    const existing = record.path ? this.byPath(record.path) : null;
    if (existing) {
      this.setText(existing.id, record.text);
      existing.eol = record.eol;
      existing.dirty = true;
      existing.externallyModified = options.externallyModified ?? false;
      return existing;
    }
    if (!record.path) {
      const number = /-(\d+)$/.exec(record.name);
      if (number) this.#untitledCounter = Math.max(this.#untitledCounter, Number(number[1]));
    }
    const doc: Doc = {
      id: `doc-${++this.#idCounter}`,
      path: record.path,
      name: record.name,
      dirty: true,
      version: 1,
      eol: record.eol,
      externallyModified: options.externallyModified ?? false,
    };
    this.#pendingText.set(doc.id, normalizeEol(record.text));
    this.list.push(doc);
    if (!this.activeId) this.activeId = doc.id;
    if (record.path && options.fileExists) {
      settings.addRecentFile(record.path);
      void this.#watch(doc.id, record.path);
    } else if (record.path) {
      this.#missingFile.add(doc.id);
    }
    emit("document:opened", { docId: doc.id });
    return this.byId(doc.id)!;
  }

  async openWithDialog(): Promise<void> {
    const paths = await platform().pickFiles({
      multiple: true,
      defaultPath: this.#defaultDirectory() ?? undefined,
      filters: [
        { name: t("core.filter.markdown"), extensions: ["md", "markdown", "mdown", "mkd", "mdx", "txt"] },
        { name: t("core.filter.all"), extensions: ["*"] },
      ],
    });
    for (const path of paths) await this.open(path);
  }

  // --- Saving ----------------------------------------------------------------

  /** Save a document (defaults to the active one). Resolves to false when cancelled or failed. */
  async save(id: string | null = this.activeId): Promise<boolean> {
    const doc = this.byId(id);
    if (!doc) return false;
    if (!doc.path) return this.saveAs(doc.id);
    return this.#write(doc, doc.path);
  }

  async saveAs(id: string | null = this.activeId): Promise<boolean> {
    const doc = this.byId(id);
    if (!doc) return false;
    const directory = doc.path ? dirname(doc.path) : this.#defaultDirectory();
    const fileName = doc.path ? doc.name : `${doc.name}.md`;
    const target = await platform().pickSavePath({
      defaultPath: directory ? joinPath(directory, fileName) : fileName,
      filters: [{ name: t("core.filter.markdown"), extensions: ["md", "markdown", "txt"] }],
    });
    if (!target) return false;
    const other = this.byPath(target);
    if (other && other.id !== doc.id) this.#drop(other.id);
    return this.#write(doc, target);
  }

  /**
   * Save a document to an explicit path without any dialog (used by the MCP
   * bridge). A tab already showing `path` is closed. Resolves to false on failure.
   */
  async saveTo(id: string, path: string): Promise<boolean> {
    const doc = this.byId(id);
    if (!doc) return false;
    const other = this.byPath(path);
    if (other && other.id !== doc.id) this.#drop(other.id);
    return this.#write(doc, path);
  }

  async saveAll(): Promise<boolean> {
    let ok = true;
    for (const doc of [...this.list]) {
      if (doc.dirty) ok = (await this.save(doc.id)) && ok;
    }
    return ok;
  }

  async #write(doc: Doc, path: string): Promise<boolean> {
    const text = this.getText(doc.id);
    const version = doc.version;
    try {
      await platform().writeTextFile(path, doc.eol === "\n" ? text : text.replace(/\n/g, doc.eol));
    } catch (error) {
      notify("error", t("core.error.save", { name: basename(path) }), errorMessage(error));
      return false;
    }
    if (doc.path !== path) {
      this.#unwatch.get(doc.id)?.();
      this.#unwatch.delete(doc.id);
      doc.path = path;
      doc.name = basename(path);
      settings.addRecentFile(path);
      void this.#watch(doc.id, path);
    } else if (this.#missingFile.has(doc.id)) {
      settings.addRecentFile(path);
      void this.#watch(doc.id, path);
    }
    this.#missingFile.delete(doc.id);
    // Only clear the dirty flag when nothing was typed while writing.
    if (doc.version === version) doc.dirty = false;
    doc.externallyModified = false;
    emit("document:saved", { docId: doc.id, path });
    return true;
  }

  /** Re-read a document from disk, discarding unsaved changes (asks first when dirty). */
  async reload(id: string | null = this.activeId, options: { force?: boolean } = {}): Promise<boolean> {
    const doc = this.byId(id);
    if (!doc?.path) return false;
    if (doc.dirty && !options.force) {
      const answer = await ask({
        title: t("core.dialog.reload.title"),
        message: t("core.dialog.reload.message", { name: doc.name }),
        buttons: [
          { id: "reload", label: t("core.dialog.reload.confirm"), kind: "danger" },
          { id: "keep", label: t("core.dialog.reload.keep") },
        ],
        cancelId: "keep",
      });
      if (answer !== "reload") {
        doc.externallyModified = false;
        return false;
      }
    }
    try {
      const raw = await platform().readTextFile(doc.path);
      doc.eol = detectEol(raw);
      this.setText(doc.id, raw);
      doc.dirty = false;
      doc.externallyModified = false;
      return true;
    } catch (error) {
      notify("error", t("core.error.open", { name: doc.name }), errorMessage(error));
      return false;
    }
  }

  // --- Closing ---------------------------------------------------------------

  /** Close a tab, asking to save unsaved changes. Resolves to false when cancelled. */
  async close(id: string | null = this.activeId, options: { force?: boolean } = {}): Promise<boolean> {
    const doc = this.byId(id);
    if (!doc) return true;
    if (doc.dirty && !options.force && !(await this.#resolveUnsaved(doc))) return false;
    if (doc.path) this.#closedPaths.push(doc.path);
    this.#drop(doc.id);
    return true;
  }

  /**
   * Close every document located in `dir` (used when the folder is closed). Unsaved
   * documents are asked about one by one first; nothing is closed when one is cancelled
   * or cannot be saved. Resolves to false in that case.
   */
  async closeInside(dir: string): Promise<boolean> {
    const inside = this.list.filter((doc) => doc.path !== null && isInsideDir(dir, doc.path));
    const active = this.activeId;
    for (const doc of inside) {
      if (doc.dirty && !(await this.#resolveUnsaved(doc))) {
        if (this.byId(active)) this.activeId = active;
        return false;
      }
    }
    for (const doc of inside) {
      if (doc.path) this.#closedPaths.push(doc.path);
      this.#drop(doc.id);
    }
    return true;
  }

  /** Unsaved changes of a document, compared with its file on disk (nothing for a new file). */
  async unsavedChanges(id: string): Promise<TextDiff> {
    const doc = this.byId(id);
    if (!doc) return diffLines("", "");
    let saved = "";
    if (doc.path) {
      try {
        saved = normalizeEol(await platform().readTextFile(doc.path));
      } catch {
        // The file is gone or unreadable: saving would write every line.
      }
    }
    return diffLines(saved, this.getText(doc.id));
  }

  /**
   * Ask what to do with the unsaved changes of a document, and save when asked to.
   * Resolves to false when the user cancels or the save fails; the tab is left open.
   */
  async #resolveUnsaved(doc: Doc): Promise<boolean> {
    this.activeId = doc.id;
    const answer = await ask({
      title: t("core.dialog.unsaved.title"),
      message: t("core.dialog.unsaved.message", { name: doc.name }),
      detail: t("core.dialog.unsaved.detail"),
      buttons: [
        { id: "save", label: t("core.dialog.unsaved.save"), kind: "primary" },
        { id: "discard", label: t("core.dialog.unsaved.discard"), kind: "danger" },
        { id: "cancel", label: t("core.dialog.cancel") },
      ],
      cancelId: "cancel",
      changes: {
        showLabel: t("core.dialog.unsaved.showChanges"),
        hideLabel: t("core.dialog.unsaved.hideChanges"),
        emptyLabel: t("core.dialog.unsaved.noChanges"),
        truncatedLabel: t("core.dialog.unsaved.truncated"),
        load: () => this.unsavedChanges(doc.id),
      },
    });
    if (answer === "cancel" || answer === null) return false;
    return answer !== "save" || (await this.save(doc.id));
  }

  async closeAll(): Promise<boolean> {
    for (const doc of [...this.list]) {
      if (!(await this.close(doc.id))) return false;
    }
    return true;
  }

  async closeOthers(id: string | null = this.activeId): Promise<boolean> {
    for (const doc of [...this.list]) {
      if (doc.id !== id && !(await this.close(doc.id))) return false;
    }
    return true;
  }

  /**
   * Ask what to do with every unsaved document without closing any tab
   * (used when the window closes). Resolves to false when the user cancels.
   */
  async confirmUnsaved(): Promise<boolean> {
    for (const doc of [...this.list]) {
      if (doc.dirty && !(await this.#resolveUnsaved(doc))) return false;
    }
    return true;
  }

  async reopenClosed(): Promise<void> {
    const path = this.#closedPaths.pop();
    if (path) await this.open(path);
  }

  #drop(id: string): void {
    const index = this.list.findIndex((doc) => doc.id === id);
    if (index < 0) return;
    this.list.splice(index, 1);
    this.#pendingText.delete(id);
    this.#unwatch.get(id)?.();
    this.#unwatch.delete(id);
    this.#missingFile.delete(id);
    editorBridge()?.dispose(id);
    if (this.activeId === id) {
      this.activeId = this.list[Math.min(index, this.list.length - 1)]?.id ?? null;
    }
    emit("document:closed", { docId: id });
  }

  // --- Tabs ------------------------------------------------------------------

  setActive(id: string): void {
    if (this.byId(id)) this.activeId = id;
  }

  /** Activate the next (+1) or previous (-1) tab, wrapping around. */
  cycle(delta: 1 | -1): void {
    if (this.list.length < 2) return;
    const index = this.list.findIndex((doc) => doc.id === this.activeId);
    const next = (index + delta + this.list.length) % this.list.length;
    this.activeId = this.list[next].id;
  }

  /** Move a tab to a new index (drag and drop reordering). */
  move(id: string, toIndex: number): void {
    const from = this.list.findIndex((doc) => doc.id === id);
    if (from < 0 || from === toIndex) return;
    const [doc] = this.list.splice(from, 1);
    this.list.splice(Math.max(0, Math.min(toIndex, this.list.length)), 0, doc);
  }

  /** A document's path was renamed/moved on disk through the app. */
  handleRenamed(from: string, to: string): void {
    for (const doc of this.list) {
      if (!doc.path) continue;
      if (doc.path === from) {
        doc.path = to;
        doc.name = basename(to);
      } else if (doc.path.startsWith(from + "/") || doc.path.startsWith(from + "\\")) {
        doc.path = to + doc.path.slice(from.length);
      } else continue;
      this.#unwatch.get(doc.id)?.();
      this.#unwatch.delete(doc.id);
      void this.#watch(doc.id, doc.path);
    }
  }

  get hasUnsaved(): boolean {
    return this.list.some((doc) => doc.dirty);
  }

  // --- Internals -------------------------------------------------------------

  #defaultDirectory(): string | null {
    const active = this.active;
    if (active?.path) return dirname(active.path);
    return settings.value.workspace.folder ?? settings.value.export.lastDirectory;
  }

  async #watch(id: string, path: string): Promise<void> {
    try {
      const unwatch = await platform().watch(path, false, () => void this.#onDiskChange(id));
      if (this.byId(id)?.path === path) this.#unwatch.set(id, unwatch);
      else unwatch();
    } catch (error) {
      console.warn(`[documents] cannot watch ${path}`, error);
    }
  }

  async #onDiskChange(id: string): Promise<void> {
    const doc = this.byId(id);
    if (!doc?.path) return;
    let raw: string;
    try {
      raw = await platform().readTextFile(doc.path);
    } catch {
      return; // deleted or temporarily unavailable: keep the buffer as is
    }
    if (normalizeEol(raw) === this.getText(id)) return; // our own save, or no real change
    if (doc.dirty) {
      doc.externallyModified = true;
      return;
    }
    doc.eol = detectEol(raw);
    this.setText(id, raw);
    doc.dirty = false;
    notify("info", t("core.notice.reloaded", { name: doc.name }));
  }
}

export const documents = new DocumentsStore();
