/**
 * Shared state of the live preview: resolved options, the "reveal" state
 * (which selection ranges show raw source) and a few effects.
 */
import { Facet, StateEffect, StateField, type EditorState, type Transaction } from "@codemirror/state";
import type { LivePreviewOptions } from "./index";

export interface ResolvedOptions {
  resolveImageUrl: (src: string) => string;
  openLink: (href: string) => void;
  math: boolean;
  mermaid: boolean;
}

export function resolveOptions(options: LivePreviewOptions = {}): ResolvedOptions {
  return {
    resolveImageUrl: options.resolveImageUrl ?? ((src) => src),
    openLink: options.openLink ?? (() => {}),
    math: options.math !== false,
    mermaid: options.mermaid !== false,
  };
}

export const liveOptions = Facet.define<ResolvedOptions, ResolvedOptions>({
  combine: (values) => values[0] ?? resolveOptions(),
});

/** Editor focus changed (fed by `EditorView.focusChangeEffect`). */
export const setFocused = StateEffect.define<boolean>();
/** A mouse button went down / up in the content: reveal is frozen while pressed. */
export const setPointerDown = StateEffect.define<boolean>();
/** Force a rebuild of every decoration (theme switch, async data loaded...). */
export const refreshLive = StateEffect.define<null>();

export interface SelRange {
  readonly from: number;
  readonly to: number;
}

export interface RevealState {
  readonly focused: boolean;
  readonly pointerDown: boolean;
  /**
   * The selection ranges that reveal raw source. Empty when the editor is
   * unfocused or read-only (everything rendered). Frozen while the pointer is
   * down so a click does not reflow the content under the mouse.
   */
  readonly ranges: readonly SelRange[];
  /** Bumped by `refreshLive`. */
  readonly generation: number;
  /**
   * The selection was moved by search while focus is in the search panel:
   * reveal it anyway so the match is visible.
   */
  readonly searching: boolean;
}

function sameRanges(a: readonly SelRange[], b: readonly SelRange[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i].from !== b[i].from || a[i].to !== b[i].to) return false;
  return true;
}

function activeRanges(state: EditorState, focused: boolean): readonly SelRange[] {
  if (!focused || state.readOnly) return [];
  return state.selection.ranges.map((r) => ({ from: r.from, to: r.to }));
}

export const revealField = StateField.define<RevealState>({
  create(state) {
    return { focused: false, pointerDown: false, ranges: activeRanges(state, false), generation: 0, searching: false };
  },
  update(value, tr: Transaction) {
    let { focused, pointerDown, generation, searching } = value;
    for (const e of tr.effects) {
      if (e.is(setFocused)) {
        focused = e.value;
        searching = false;
      } else if (e.is(setPointerDown)) pointerDown = e.value;
      else if (e.is(refreshLive)) generation++;
    }
    if (tr.isUserEvent("select.search")) searching = true;
    else if (tr.selection) searching = false;
    let ranges: readonly SelRange[];
    if (pointerDown && focused) {
      ranges = tr.docChanged
        ? value.ranges.map((r) => ({ from: tr.changes.mapPos(r.from, -1), to: tr.changes.mapPos(r.to, 1) }))
        : value.ranges;
    } else {
      ranges = activeRanges(tr.state, focused || searching);
    }
    if (
      focused === value.focused &&
      pointerDown === value.pointerDown &&
      generation === value.generation &&
      searching === value.searching &&
      sameRanges(ranges, value.ranges)
    )
      return value;
    return { focused, pointerDown, ranges, generation, searching };
  },
});

/**
 * True when an element spanning `from..to` must show its raw source: some
 * selection endpoint lies inside it (inclusive bounds). Elements entirely
 * enclosed by a selection stay rendered, so "select all" does not turn the
 * whole document into source.
 */
export function touches(ranges: readonly SelRange[], from: number, to: number): boolean {
  for (const r of ranges) {
    if ((r.from >= from && r.from <= to) || (r.to >= from && r.to <= to)) return true;
  }
  return false;
}

/** True when a non-empty selection range strictly contains `from..to` (without touching it). */
export function enclosed(ranges: readonly SelRange[], from: number, to: number): boolean {
  for (const r of ranges) if (r.from < from && r.to > to) return true;
  return false;
}

/** True when a selection endpoint lies strictly inside `from..to`. */
export function touchesStrictly(ranges: readonly SelRange[], from: number, to: number): boolean {
  for (const r of ranges) {
    if ((r.from > from && r.from < to) || (r.to > from && r.to < to)) return true;
  }
  return false;
}

/** True when a selection endpoint sits on one of the lines spanned by `from..to`. */
export function touchesLines(state: EditorState, ranges: readonly SelRange[], from: number, to: number): boolean {
  if (!ranges.length) return false;
  const a = state.doc.lineAt(from).from;
  const b = state.doc.lineAt(to).to;
  return touches(ranges, a, b);
}

export function isDarkTheme(): boolean {
  if (typeof document === "undefined") return false;
  const theme = document.documentElement.dataset.theme;
  if (theme) return theme === "dark";
  return typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;
}
