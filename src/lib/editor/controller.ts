/**
 * The editor "brain", independent of Svelte: per-document `EditorState`s, the
 * single `EditorView` (when mounted), the `EditorBridge` implementation and
 * scroll synchronisation.
 *
 * It lives at module scope so document text (owned by the editor once a state
 * exists) survives the view being unmounted, and so commands registered before
 * the view exists can look it up lazily.
 */
import { EditorSelection, EditorState, type Extension, type Text, type TransactionSpec } from "@codemirror/state";
import { EditorView, type ViewUpdate } from "@codemirror/view";
import { documents } from "../core/documents.svelte";
import { registerEditorBridge, type EditorBridge } from "../core/editor-bridge";
import { emit } from "../core/events";
import type { CursorInfo, SelectionInfo, TextEdit } from "../core/types";
import { uiState } from "../core/ui-state.svelte";
import {
  buildExtensions,
  createSlots,
  defaultEditorConfig,
  reconfigureEffects,
  type EditorConfig,
  type EditorHooks,
  type Slots,
} from "./extensions";
import { imageDropMark } from "./image-drop";
import { linkContextMenu } from "./link-menu";
import { imagePaste } from "./image-paste";
import { filePaste, openLink, resolveImageUrl, slugify } from "./links";
import { selectionStack } from "./selection-stack";

/** Smallest single replacement turning `a` into `b` (common prefix/suffix trimmed). */
export function minimalDiff(a: string, b: string): TextEdit | null {
  if (a === b) return null;
  const max = Math.min(a.length, b.length);
  let start = 0;
  while (start < max && a.charCodeAt(start) === b.charCodeAt(start)) start++;
  // Do not split a surrogate pair.
  if (start > 0 && start < max && isLowSurrogate(a.charCodeAt(start))) start--;
  let end = 0;
  while (end < max - start && a.charCodeAt(a.length - 1 - end) === b.charCodeAt(b.length - 1 - end)) end++;
  if (end > 0 && isLowSurrogate(a.charCodeAt(a.length - end))) end--;
  return { from: start, to: a.length - end, insert: b.slice(start, b.length - end) };
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

function lineColumn(state: EditorState, pos: number): { line: number; column: number } {
  const line = state.doc.lineAt(pos);
  return { line: line.number, column: pos - line.from + 1 };
}

export function cursorInfo(state: EditorState): CursorInfo {
  const main = state.selection.main;
  const { line, column } = lineColumn(state, main.head);
  let selectionLength = 0;
  for (const range of state.selection.ranges) selectionLength += range.to - range.from;
  return { line, column, offset: main.head, selectionLength, selections: state.selection.ranges.length };
}

const SCROLL_SUPPRESS_MS = 60;

export class EditorController {
  readonly states = new Map<string, EditorState>();
  readonly slots: Slots;
  view: EditorView | null = null;
  /** Document currently shown in the view (or that will be when the view mounts). */
  activeId: string | null = null;
  config: EditorConfig = defaultEditorConfig;

  /** Saved scroll position per document: first visible position and the pixel offset into its line. */
  #scroll = new Map<string, { pos: number; offset: number }>();
  #textCache = new WeakMap<Text, string>();
  #emptyState: EditorState | null = null;
  #suppressScrollUntil = 0;
  #suppressToken = 0;
  #scrollFrame = 0;
  #detachScroll: (() => void) | null = null;

  readonly #hooks: EditorHooks;

  constructor() {
    this.#hooks = {
      live: {
        resolveImageUrl,
        openLink: (href) => openLink(href, (anchor) => this.revealAnchor(anchor)),
      },
      extra: [
        selectionStack,
        filePaste,
        imagePaste,
        imageDropMark,
        linkContextMenu((href) => openLink(href, (anchor) => this.revealAnchor(anchor))),
        EditorView.updateListener.of((update) => this.#onUpdate(update)),
      ],
    };
    this.slots = createSlots(this.#hooks);
  }

  // --- States -----------------------------------------------------------------

  #extensions(): Extension {
    return buildExtensions(this.slots, this.config, this.#hooks);
  }

  /** The state of a document, created from the document store on first use. */
  ensureState(id: string): EditorState | null {
    const existing = this.states.get(id);
    if (existing) return existing;
    if (!documents.byId(id)) return null;
    const state = EditorState.create({ doc: documents.takeInitialText(id), extensions: this.#extensions() });
    this.states.set(id, state);
    return state;
  }

  /** Current state of a document (the view's for the active one). */
  stateOf(id: string): EditorState | undefined {
    if (id === this.activeId && this.view && this.states.has(id)) return this.view.state;
    return this.states.get(id);
  }

  /** Apply a transaction to a document, whether or not it is the one in the view. */
  apply(id: string, spec: TransactionSpec): void {
    if (this.view && id === this.activeId && this.states.has(id)) {
      this.view.dispatch(spec); // the update listener stores the state and marks the document changed
      return;
    }
    const state = this.ensureState(id);
    if (!state) return;
    const tr = state.update(spec);
    this.states.set(id, tr.state);
    if (tr.docChanged) documents.markChanged(id);
  }

  #onUpdate(update: ViewUpdate): void {
    const id = this.activeId;
    if (!id || update.view !== this.view || !this.states.has(id)) return;
    this.states.set(id, update.state);
    if (update.docChanged) documents.markChanged(id);
    if (update.docChanged || update.selectionSet) uiState.cursor = cursorInfo(update.state);
  }

  // --- View -------------------------------------------------------------------

  /** Mount the view in `parent`. */
  attach(parent: HTMLElement): EditorView {
    const view = new EditorView({ parent, state: this.#placeholderState() });
    this.view = view;
    const onScroll = () => this.#onScroll();
    view.scrollDOM.addEventListener("scroll", onScroll, { passive: true });
    this.#detachScroll = () => view.scrollDOM.removeEventListener("scroll", onScroll);
    const id = this.activeId;
    this.activeId = null;
    this.activate(id);
    return view;
  }

  detach(): void {
    const view = this.view;
    if (!view) return;
    if (this.activeId && this.states.has(this.activeId)) {
      this.states.set(this.activeId, view.state);
      this.#scroll.set(this.activeId, this.#scrollAnchor(view));
    }
    this.#detachScroll?.();
    this.#detachScroll = null;
    cancelAnimationFrame(this.#scrollFrame);
    this.view = null;
    view.destroy();
  }

  #placeholderState(): EditorState {
    this.#emptyState ??= EditorState.create({
      doc: "",
      extensions: [EditorState.readOnly.of(true), EditorView.editable.of(false)],
    });
    return this.#emptyState;
  }

  /** Show a document in the view (null = none). */
  activate(id: string | null): void {
    const view = this.view;
    if (!view) {
      this.activeId = id;
      return;
    }
    const previous = this.activeId;
    if (previous === id && (id === null || view.state === this.states.get(id))) return;
    if (previous && this.states.has(previous)) {
      this.states.set(previous, view.state);
      this.#scroll.set(previous, this.#scrollAnchor(view));
    }
    this.activeId = id;
    const state = id ? this.ensureState(id) : null;
    if (!id || !state) {
      this.activeId = null;
      view.setState(this.#placeholderState());
      uiState.cursor = null;
      return;
    }
    const effects = reconfigureEffects(this.slots, state, this.config);
    const next = effects.length ? state.update({ effects }).state : state;
    this.states.set(id, next);
    this.#suppressScroll();
    view.setState(next);
    const anchor = this.#scroll.get(id);
    if (anchor && anchor.pos <= next.doc.length) {
      // Measured during the next frame with real line heights (a CodeMirror scroll
      // snapshot is applied against estimated heights after setState and drifts).
      view.dispatch({ effects: EditorView.scrollIntoView(anchor.pos, { y: "start", yMargin: -anchor.offset }) });
      this.#correctScroll(view, id, anchor);
    }
    else if (next.selection.main.head > 0) view.dispatch({ effects: EditorView.scrollIntoView(next.selection.main.head, { y: "center" }) });
    // A document shown for the first time starts at the top, not at the previous document's offset.
    else view.scrollDOM.scrollTop = 0;
    uiState.cursor = cursorInfo(next);
  }

  /** Apply a new configuration to the view (other states are updated when activated). */
  setConfig(config: EditorConfig): void {
    this.config = config;
    const view = this.view;
    if (!view || !this.activeId) return;
    const effects = reconfigureEffects(this.slots, view.state, config);
    if (effects.length) view.dispatch({ effects });
  }

  /** The view when it shows a document. */
  activeView(): EditorView | null {
    return this.view && this.activeId && this.states.has(this.activeId) ? this.view : null;
  }

  dispose(id: string): void {
    this.states.delete(id);
    this.#scroll.delete(id);
    if (id === this.activeId && this.view) {
      // Keep the view from writing the closed document back on the next switch.
      this.activeId = null;
      this.view.setState(this.#placeholderState());
      uiState.cursor = null;
    }
  }

  // --- Scroll sync ----------------------------------------------------------------

  /**
   * Ignore the scroll events caused by a programmatic scroll: CodeMirror applies
   * it during its next measure frame and the browser reports it afterwards, so
   * wait two frames plus a short delay.
   */
  #suppressScroll(): void {
    const token = ++this.#suppressToken;
    this.#suppressScrollUntil = Infinity;
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (token === this.#suppressToken) this.#suppressScrollUntil = performance.now() + SCROLL_SUPPRESS_MS;
      }),
    );
  }

  #onScroll(): void {
    if (performance.now() < this.#suppressScrollUntil) return;
    if (this.#scrollFrame) return;
    this.#scrollFrame = requestAnimationFrame(() => {
      this.#scrollFrame = 0;
      const view = this.activeView();
      if (!view || !this.activeId) return;
      emit("editor:scroll", { docId: this.activeId, line: this.topLine(view) });
    });
  }

  /**
   * Line heights above the viewport are re-estimated after `setState`, and
   * CodeMirror's own scroll anchoring can shift the restored position slightly
   * once lines are measured: once things settle, put the anchor back exactly.
   */
  #correctScroll(view: EditorView, id: string, anchor: { pos: number; offset: number }): void {
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (this.view !== view || this.activeId !== id || anchor.pos > view.state.doc.length) return;
        const rect = view.coordsAtPos(anchor.pos, 1);
        if (!rect) return;
        const delta = rect.top - (view.scrollDOM.getBoundingClientRect().top - anchor.offset);
        if (Math.abs(delta) < 1) return;
        this.#suppressScroll();
        view.scrollDOM.scrollTop += delta;
      }),
    );
  }

  /**
   * First visible line and how far (px) its text top is above the viewport top.
   * Measured against the text rectangle because that is what `scrollIntoView`
   * aligns when restoring.
   */
  #scrollAnchor(view: EditorView): { pos: number; offset: number } {
    const scrollerTop = view.scrollDOM.getBoundingClientRect().top;
    const height = scrollerTop - view.documentTop;
    if (height <= 0) return { pos: 0, offset: height };
    const block = view.lineBlockAtHeight(height);
    const rect = view.coordsAtPos(block.from, 1);
    return { pos: block.from, offset: rect ? scrollerTop - rect.top : height - block.top };
  }

  /** Fractional 0-based source line at the top of the viewport. */
  topLine(view: EditorView): number {
    const height = view.scrollDOM.getBoundingClientRect().top - view.documentTop;
    if (height <= 0) return 0;
    const block = view.lineBlockAtHeight(height);
    const line = view.state.doc.lineAt(block.from).number - 1;
    const fraction = block.height > 0 ? Math.min(1, Math.max(0, (height - block.top) / block.height)) : 0;
    return line + fraction;
  }

  scrollToLine(line: number): void {
    const view = this.activeView();
    if (!view || !Number.isFinite(line)) return;
    const doc = view.state.doc;
    const clamped = Math.max(0, Math.min(line, doc.lines - 1));
    const index = Math.floor(clamped);
    const pos = doc.line(index + 1).from;
    const block = view.lineBlockAt(pos);
    // Scrolled during the next measure phase, with up-to-date line heights.
    this.#suppressScroll();
    view.dispatch({ effects: EditorView.scrollIntoView(pos, { y: "start", yMargin: -(clamped - index) * block.height }) });
  }

  revealAnchor(anchor: string): void {
    const state = this.activeId ? this.stateOf(this.activeId) : undefined;
    if (!state) return;
    const wanted = slugify(anchor);
    for (let n = 1; n <= state.doc.lines; n++) {
      const match = /^ {0,3}#{1,6}\s+(.*?)\s*#*\s*$/.exec(state.doc.line(n).text);
      if (match && slugify(match[1]) === wanted) {
        this.bridge.revealLine(n);
        return;
      }
    }
  }

  // --- Bridge -----------------------------------------------------------------------

  readonly bridge: EditorBridge = {
    read: (docId) => {
      const state = this.stateOf(docId);
      if (!state) return undefined;
      let text = this.#textCache.get(state.doc);
      if (text === undefined) {
        text = state.doc.toString();
        this.#textCache.set(state.doc, text);
      }
      return text;
    },

    write: (docId, text) => {
      const state = this.ensureState(docId);
      if (!state) return;
      const current = this.bridge.read(docId) ?? "";
      const edit = minimalDiff(current, text);
      if (!edit) return;
      this.apply(docId, { changes: edit, userEvent: "input.replace" });
    },

    applyEdits: (docId, edits) => {
      const state = this.ensureState(docId);
      if (!state) throw new Error(`Unknown document "${docId}"`);
      if (!edits.length) return;
      const length = state.doc.length;
      const sorted = [...edits].sort((a, b) => a.from - b.from || a.to - b.to);
      let last = 0;
      for (const edit of sorted) {
        if (!Number.isInteger(edit.from) || !Number.isInteger(edit.to) || edit.from < 0 || edit.to < edit.from || edit.to > length) {
          throw new RangeError(`Invalid edit range ${edit.from}-${edit.to} (document length ${length})`);
        }
        if (edit.from < last) throw new RangeError("Edits overlap");
        last = edit.to;
      }
      this.apply(docId, {
        changes: sorted.map(({ from, to, insert }) => ({ from, to, insert })),
        userEvent: "input.replace",
      });
    },

    getSelection: (docId) => {
      const id = docId ?? this.activeId;
      const state = id ? (this.stateOf(id) ?? this.ensureState(id) ?? undefined) : undefined;
      if (!state) return null;
      const main = state.selection.main;
      const info: SelectionInfo = { from: main.from, to: main.to, text: state.sliceDoc(main.from, main.to), ...lineColumn(state, main.head) };
      return info;
    },

    setSelection: (from, to, docId) => {
      const id = docId ?? this.activeId;
      if (!id) return;
      const state = this.stateOf(id) ?? this.ensureState(id);
      if (!state) return;
      const clamp = (pos: number) => Math.max(0, Math.min(Math.trunc(pos), state.doc.length));
      const anchor = clamp(from);
      const head = clamp(to ?? from);
      if (id !== this.activeId) this.#scroll.delete(id); // reveal the selection when activated
      this.apply(id, {
        selection: EditorSelection.single(anchor, head),
        effects: EditorView.scrollIntoView(head, { y: "center" }),
      });
    },

    insertText: (text) => {
      const id = this.activeId;
      const state = id ? this.stateOf(id) : undefined;
      if (!id || !state || state.readOnly) return;
      this.apply(id, { ...state.replaceSelection(text), scrollIntoView: true, userEvent: "input" });
    },

    revealLine: (line) => {
      const id = this.activeId;
      const state = id ? this.stateOf(id) : undefined;
      if (!id || !state) return;
      const n = Math.max(1, Math.min(Math.trunc(line), state.doc.lines));
      const pos = state.doc.line(n).from;
      this.apply(id, {
        selection: EditorSelection.cursor(pos),
        effects: EditorView.scrollIntoView(pos, { y: "start", yMargin: 48 }),
      });
    },

    scrollToLine: (line) => this.scrollToLine(line),

    getCursorInfo: () => {
      const state = this.activeId ? this.stateOf(this.activeId) : undefined;
      return state ? cursorInfo(state) : null;
    },

    focus: () => {
      const view = this.activeView();
      if (!view) return;
      view.focus();
      view.requestMeasure();
    },

    hasFocus: () => this.activeView()?.hasFocus ?? false,

    dispose: (docId) => this.dispose(docId),
  };
}

/** The single editor controller of the application. */
export const editor = new EditorController();
registerEditorBridge(editor.bridge);
