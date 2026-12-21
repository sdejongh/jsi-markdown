/** Mapping between source lines and vertical positions of `[data-line]` elements. */

export interface LineAnchor {
  line: number;
  top: number;
}

/**
 * Build strictly increasing anchors (both `top` and `line`) from the `data-line`
 * elements of `root`, with `top` relative to the scroll container content.
 */
export function collectAnchors(root: HTMLElement, scroller: HTMLElement): LineAnchor[] {
  const base = scroller.getBoundingClientRect().top - scroller.scrollTop;
  const anchors: LineAnchor[] = [];
  for (const el of root.querySelectorAll<HTMLElement>("[data-line]")) {
    const line = Number(el.dataset.line);
    if (!Number.isFinite(line)) continue;
    const top = el.getBoundingClientRect().top - base;
    const last = anchors[anchors.length - 1];
    if (last && (top <= last.top || line < last.line)) continue;
    anchors.push({ line, top });
  }
  return anchors;
}

/** The first element rendered from exactly this 0-based source line, if any. */
export function lineElement(root: HTMLElement, line: number): HTMLElement | null {
  if (!Number.isInteger(line) || line < 0) return null;
  return root.querySelector<HTMLElement>(`[data-line="${line}"]`);
}

/** Fractional source line at vertical position `y`. */
export function lineAt(anchors: LineAnchor[], y: number): number {
  if (anchors.length === 0) return 0;
  if (y <= anchors[0].top) return anchors[0].line;
  let lo = 0;
  let hi = anchors.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (anchors[mid].top <= y) lo = mid;
    else hi = mid - 1;
  }
  const a = anchors[lo];
  const b = anchors[lo + 1];
  if (!b) return a.line;
  return a.line + ((y - a.top) / (b.top - a.top)) * (b.line - a.line);
}

/** Vertical position of a fractional source line. */
export function topOfLine(anchors: LineAnchor[], line: number): number {
  if (anchors.length === 0) return 0;
  if (line <= anchors[0].line) return anchors[0].top;
  let lo = 0;
  let hi = anchors.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (anchors[mid].line <= line) lo = mid;
    else hi = mid - 1;
  }
  const a = anchors[lo];
  const b = anchors[lo + 1];
  if (!b) return a.top;
  return a.top + ((line - a.line) / (b.line - a.line)) * (b.top - a.top);
}

/**
 * A vertical position that survives layout changes above it: the source line of an
 * anchor and the distance below that anchor's top. `line` is null above the first
 * anchor, where `offset` is the absolute position.
 */
export interface ScrollPosition {
  line: number | null;
  offset: number;
}

/** Describe vertical position `y` relative to the last anchor at or above it. */
export function positionAt(anchors: LineAnchor[], y: number): ScrollPosition {
  if (anchors.length === 0 || y < anchors[0].top) return { line: null, offset: y };
  let lo = 0;
  let hi = anchors.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (anchors[mid].top <= y) lo = mid;
    else hi = mid - 1;
  }
  // Several anchors can share a line: `topOfPosition` resolves a line to the first of them.
  while (lo > 0 && anchors[lo - 1].line === anchors[lo].line) lo--;
  return { line: anchors[lo].line, offset: y - anchors[lo].top };
}

/**
 * Inverse of `positionAt` in the current layout. When the line has no anchor any more
 * (the document changed), the closest anchor above it is used.
 */
export function topOfPosition(anchors: LineAnchor[], position: ScrollPosition): number {
  const { line, offset } = position;
  if (line === null || anchors.length === 0) return offset;
  // First anchor whose line is not before `line`.
  let lo = 0;
  let hi = anchors.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (anchors[mid].line < line) lo = mid + 1;
    else hi = mid;
  }
  const anchor = anchors[lo]?.line === line ? anchors[lo] : (anchors[lo - 1] ?? anchors[lo]);
  return anchor.top + offset;
}
