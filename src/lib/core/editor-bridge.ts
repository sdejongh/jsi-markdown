/**
 * Contract between the editor module (which owns the CodeMirror instance and
 * the per-document editor states) and everything else (document store,
 * commands, MCP bridge, outline panel...).
 *
 * The editor module calls `registerEditorBridge()` when it mounts.
 * All offsets are UTF-16 code unit offsets; lines are 1-based unless noted.
 */
import type { CursorInfo, SelectionInfo, TextEdit } from "./types";

export interface EditorBridge {
  /** Current text of a document, or `undefined` if the editor has no state for it yet. */
  read(docId: string): string | undefined;
  /** Replace the whole text of a document as one undoable change. */
  write(docId: string, text: string): void;
  /** Apply several non-overlapping edits (offsets relative to the current text) as one undoable change. */
  applyEdits(docId: string, edits: TextEdit[]): void;
  /** Selection of a document (defaults to the active one). */
  getSelection(docId?: string): SelectionInfo | null;
  /** Set the selection of a document (defaults to the active one) and scroll it into view. */
  setSelection(from: number, to?: number, docId?: string): void;
  /** Replace the current selection(s) of the active document with `text`. */
  insertText(text: string): void;
  /** Move the cursor to the start of a 1-based line and scroll it into view (active document). */
  revealLine(line: number): void;
  /** Scroll so that the given fractional 0-based source line is at the top, without emitting `editor:scroll`. */
  scrollToLine(line: number): void;
  getCursorInfo(): CursorInfo | null;
  focus(): void;
  hasFocus(): boolean;
  /** Forget the editor state (undo history, selection) of a closed document. */
  dispose(docId: string): void;
}

let bridge: EditorBridge | null = null;

export function registerEditorBridge(next: EditorBridge | null): void {
  bridge = next;
}

/** The editor bridge, or `null` when no editor is mounted (tests, startup). */
export function editorBridge(): EditorBridge | null {
  return bridge;
}
