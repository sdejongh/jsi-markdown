/**
 * Markdown formatting logic as pure functions: `EditorState -> TransactionSpec | null`.
 *
 * `null` means "nothing to do" so the command returns `false` and a key event
 * can fall through. Every function works with multiple selection ranges.
 */
import {
  EditorSelection,
  type ChangeSpec,
  type EditorState,
  type Line,
  type SelectionRange,
  type TransactionSpec,
} from "@codemirror/state";
import { ensureSyntaxTree } from "@codemirror/language";

export type Formatter = (state: EditorState) => TransactionSpec | null;

// ---------------------------------------------------------------------------
// Inline markers
// ---------------------------------------------------------------------------

export type InlineKind = "bold" | "italic" | "strikethrough" | "code" | "math";

interface InlineSpec {
  /** Characters that form the marker run. */
  chars: string;
  /** Marker inserted when adding. */
  marker: string;
  /** Whether a run of `n` marker characters contains this style. */
  has: (n: number) => boolean;
  /** Run length after removing this style from a run of `n`. */
  remove: (n: number) => number;
}

const INLINE: Record<InlineKind, InlineSpec> = {
  // `*`/`_` runs combine: 1 = italic, 2 = bold, 3 = both.
  bold: { chars: "*_", marker: "**", has: (n) => n >= 2, remove: (n) => n - 2 },
  italic: { chars: "*_", marker: "*", has: (n) => n === 1 || n === 3, remove: (n) => n - 1 },
  strikethrough: { chars: "~", marker: "~~", has: (n) => n >= 1, remove: () => 0 },
  code: { chars: "`", marker: "`", has: (n) => n >= 1, remove: () => 0 },
  math: { chars: "$", marker: "$", has: (n) => n === 1, remove: () => 0 },
};

function runForward(text: string, start: number, ch: string): number {
  let n = 0;
  while (start + n < text.length && text[start + n] === ch) n++;
  return n;
}

function runBackward(text: string, end: number, ch: string): number {
  let n = 0;
  while (end - n - 1 >= 0 && text[end - n - 1] === ch) n++;
  return n;
}

/** Marker char and run length on both sides of `[from, to)` inside `text`, or null. */
function surroundingRun(text: string, from: number, to: number, spec: InlineSpec): { ch: string; n: number } | null {
  const before = text[from - 1];
  if (!before || !spec.chars.includes(before) || text[to] !== before) return null;
  const n = Math.min(runBackward(text, from, before), runForward(text, to, before));
  return n > 0 ? { ch: before, n } : null;
}

/** Marker run at both ends of `text` itself (inner content must stay non-empty). */
function innerRun(text: string, spec: InlineSpec): { ch: string; n: number } | null {
  const first = text[0];
  if (!first || !spec.chars.includes(first) || text[text.length - 1] !== first) return null;
  let n = Math.min(runForward(text, 0, first), runBackward(text, text.length, first));
  if (n * 2 >= text.length) return null;
  return n > 0 ? { ch: first, n } : null;
}

function codeMarker(content: string): { open: string; close: string } {
  let longest = 0;
  for (const match of content.matchAll(/`+/g)) longest = Math.max(longest, match[0].length);
  if (!longest) return { open: "`", close: "`" };
  const fence = "`".repeat(longest + 1);
  const pad = content.startsWith("`") || content.endsWith("`") ? " " : "";
  return { open: fence + pad, close: pad + fence };
}

/** Toggle one inline segment that lies within a single line. Offsets are absolute. */
function toggleSegment(
  state: EditorState,
  line: Line,
  from: number,
  to: number,
  spec: InlineSpec,
  kind: InlineKind,
): { changes: ChangeSpec[]; range: (map: (pos: number, assoc: number) => number) => SelectionRange } {
  const text = line.text;
  let a = from - line.from;
  let b = to - line.from;
  const selected = text.slice(a, b);

  // 1. Markers selected together with the text: "**word**".
  const inner = innerRun(selected, spec);
  if (inner && spec.has(inner.n)) {
    const keep = inner.ch.repeat(spec.remove(inner.n));
    const content = selected.slice(inner.n, selected.length - inner.n);
    const insert = keep + content + keep;
    return {
      changes: [{ from, to, insert }],
      range: (map) => {
        const start = map(from, -1) + keep.length;
        return EditorSelection.range(start, start + content.length);
      },
    };
  }

  // 2. Markers just outside the selection.
  const outer = surroundingRun(text, a, b, spec);
  if (outer && spec.has(outer.n)) {
    const drop = outer.n - spec.remove(outer.n);
    return {
      changes: [
        { from: from - drop, to: from },
        { from: to, to: to + drop },
      ],
      range: (map) => EditorSelection.range(map(from, 1), map(to, -1)),
    };
  }

  // 3. Add markers, keeping surrounding whitespace outside of them.
  const lead = selected.length - selected.trimStart().length;
  const trail = selected.length - selected.trimEnd().length;
  if (lead + trail < selected.length) {
    a += lead;
    b -= trail;
  }
  const start = line.from + a;
  const end = line.from + b;
  const content = text.slice(a, b);
  let open = spec.marker;
  let close = spec.marker;
  if (kind === "code") ({ open, close } = codeMarker(content));
  else if (outer && spec.chars.length > 1) open = close = outer.ch.repeat(spec.marker.length);
  return {
    changes: [
      { from: start, insert: open },
      { from: end, insert: close },
    ],
    range: (map) => EditorSelection.range(map(start, 1), map(end, -1)),
  };
}

/** Smart toggle of an inline style on every selection range. */
export function toggleInline(kind: InlineKind): Formatter {
  const spec = INLINE[kind];
  return (state) =>
    state.changeByRange((range) => {
      if (range.empty) return toggleAtCursor(state, range.head, spec, kind);
      const startLine = state.doc.lineAt(range.from);
      const endLine = state.doc.lineAt(range.to);
      if (startLine.number === endLine.number) {
        const result = toggleSegment(state, startLine, range.from, range.to, spec, kind);
        const changes = state.changes(result.changes);
        return { changes, range: result.range((pos, assoc) => changes.mapPos(pos, assoc)) };
      }
      // Multi-line: toggle every non-blank line segment on its own.
      const all: ChangeSpec[] = [];
      for (let n = startLine.number; n <= endLine.number; n++) {
        const line = state.doc.line(n);
        const from = Math.max(line.from, range.from);
        const to = Math.min(line.to, range.to);
        if (!state.sliceDoc(from, to).trim()) continue;
        all.push(...toggleSegment(state, line, from, to, spec, kind).changes);
      }
      const changes = state.changes(all);
      return {
        changes,
        range: EditorSelection.range(changes.mapPos(range.anchor, range.anchor <= range.head ? -1 : 1), changes.mapPos(range.head, range.anchor <= range.head ? 1 : -1)),
      };
    });
}

function toggleAtCursor(state: EditorState, pos: number, spec: InlineSpec, kind: InlineKind) {
  const line = state.doc.lineAt(pos);
  const word = state.wordAt(pos);
  if (word && word.from < word.to) {
    const result = toggleSegment(state, line, word.from, word.to, spec, kind);
    const changes = state.changes(result.changes);
    return { changes, range: EditorSelection.cursor(changes.mapPos(pos, 1)) };
  }
  // Empty marker pair around the cursor ("**|**"): remove it.
  const offset = pos - line.from;
  const before = line.text[offset - 1];
  if (before && spec.chars.includes(before) && line.text[offset] === before) {
    const n = Math.min(runBackward(line.text, offset, before), runForward(line.text, offset, before));
    if (n === spec.marker.length) {
      const changes = state.changes([{ from: pos - n, to: pos + n }]);
      return { changes, range: EditorSelection.cursor(pos - n) };
    }
  }
  const changes = state.changes({ from: pos, insert: spec.marker + spec.marker });
  return { changes, range: EditorSelection.cursor(pos + spec.marker.length) };
}

// ---------------------------------------------------------------------------
// Line based helpers
// ---------------------------------------------------------------------------

/** Unique lines touched by the selection, in document order. */
export function selectedLines(state: EditorState): Line[] {
  const seen = new Set<number>();
  const lines: Line[] = [];
  for (const range of state.selection.ranges) {
    const first = state.doc.lineAt(range.from).number;
    let last = state.doc.lineAt(range.to).number;
    // A selection ending at the very start of a line does not include it.
    if (last > first && state.doc.line(last).from === range.to) last--;
    for (let n = first; n <= last; n++) {
      if (seen.has(n)) continue;
      seen.add(n);
      lines.push(state.doc.line(n));
    }
  }
  return lines.sort((x, y) => x.number - y.number);
}

/** Replace the line prefix matched by `pattern` with `prefix` on each line. */
function rewritePrefixes(state: EditorState, edits: { line: Line; remove: number; insert: string }[]): TransactionSpec | null {
  const changes = edits
    .filter((e) => e.remove > 0 || e.insert)
    .map((e) => ({ from: e.line.from, to: e.line.from + e.remove, insert: e.insert }));
  if (!changes.length) return null;
  const set = state.changes(changes);
  return {
    changes: set,
    selection: state.selection.map(set, 1),
    scrollIntoView: true,
    userEvent: "input.format",
  };
}

const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+|$)/;
const QUOTE = /^ {0,3}> ?/;
const LIST = /^(\s*)(?:[-*+]|\d{1,9}[.)])(?:[ \t]+\[[ xX]\])?(?:[ \t]+|$)/;
const BULLET = /^(\s*)[-*+][ \t]+(?!\[[ xX]\])/;
const ORDERED = /^(\s*)\d{1,9}[.)][ \t]+(?!\[[ xX]\])/;
const TASK = /^(\s*)(?:[-*+]|\d{1,9}[.)])[ \t]+\[([ xX])\][ \t]?/;

export function headingLevel(text: string): number {
  const match = HEADING.exec(text);
  return match ? match[1].length : 0;
}

/** Set (or toggle off when every line already has it) a heading level; 0 = paragraph. */
export function setHeading(level: number): Formatter {
  return (state) => {
    const lines = selectedLines(state);
    const toggleOff = level > 0 && lines.every((line) => headingLevel(line.text) === level);
    return rewritePrefixes(
      state,
      lines.map((line) => {
        const match = HEADING.exec(line.text);
        const target = toggleOff ? 0 : level;
        if (!match && target === 0) return { line, remove: 0, insert: "" };
        if (!match && !line.text.trim()) return { line, remove: 0, insert: target ? "#".repeat(target) + " " : "" };
        const remove = match ? match[0].length : 0;
        return { line, remove, insert: target ? "#".repeat(target) + " " : "" };
      }),
    );
  };
}

/** Typora-like: increase = more important (paragraph -> H6 -> ... -> H1). */
export function shiftHeading(delta: 1 | -1): Formatter {
  return (state) => {
    const lines = selectedLines(state);
    const edits = lines.map((line) => {
      const match = HEADING.exec(line.text);
      const current = match ? match[1].length : 0;
      let next: number;
      if (delta > 0) next = current === 0 ? 6 : Math.max(1, current - 1);
      else next = current === 0 ? 0 : current === 6 ? 0 : current + 1;
      if (next === current) return { line, remove: 0, insert: "" };
      return { line, remove: match ? match[0].length : 0, insert: next ? "#".repeat(next) + " " : "" };
    });
    return rewritePrefixes(state, edits);
  };
}

export const toggleBlockquote: Formatter = (state) => {
  const lines = selectedLines(state);
  const content = lines.filter((line) => line.text.trim());
  const remove = content.length > 0 && content.every((line) => QUOTE.test(line.text));
  return rewritePrefixes(
    state,
    lines.map((line) => {
      if (remove) return { line, remove: QUOTE.exec(line.text)?.[0].length ?? 0, insert: "" };
      return { line, remove: 0, insert: line.text.trim() ? "> " : ">" };
    }),
  );
};

export type ListKind = "bullet" | "ordered" | "task";

/** Toggle a list type on the selected lines (blank lines are skipped). */
export function toggleList(kind: ListKind): Formatter {
  const test = kind === "bullet" ? BULLET : kind === "ordered" ? ORDERED : TASK;
  return (state) => {
    const lines = selectedLines(state).filter((line) => line.text.trim());
    if (!lines.length) {
      // Empty line: start a list item.
      const line = state.doc.lineAt(state.selection.main.head);
      const insert = kind === "bullet" ? "- " : kind === "ordered" ? "1. " : "- [ ] ";
      return rewritePrefixes(state, [{ line, remove: 0, insert }]);
    }
    const remove = lines.every((line) => test.test(line.text));
    let counter = 0;
    return rewritePrefixes(
      state,
      lines.map((line) => {
        const match = LIST.exec(line.text);
        const indent = /^\s*/.exec(line.text)![0];
        const existing = match ? match[0].length : indent.length;
        if (remove) return { line, remove: existing, insert: indent };
        counter++;
        const marker = kind === "bullet" ? "- " : kind === "ordered" ? `${counter}. ` : "- [ ] ";
        return { line, remove: existing, insert: indent + marker };
      }),
    );
  };
}

/** Check/uncheck tasks; list items become tasks, other lines become unchecked tasks. */
export const toggleTask: Formatter = (state) => {
  const lines = selectedLines(state).filter((line) => line.text.trim());
  if (!lines.length) return null;
  const changes: ChangeSpec[] = [];
  for (const line of lines) {
    const task = TASK.exec(line.text);
    if (task) {
      const at = line.from + task[0].indexOf("[") + 1;
      changes.push({ from: at, to: at + 1, insert: task[2] === " " ? "x" : " " });
      continue;
    }
    const list = LIST.exec(line.text);
    if (list) changes.push({ from: line.from + list[0].length, insert: "[ ] " });
    else {
      const indent = /^\s*/.exec(line.text)![0].length;
      changes.push({ from: line.from + indent, insert: "- [ ] " });
    }
  }
  const set = state.changes(changes);
  return { changes: set, selection: state.selection.map(set, 1), userEvent: "input.format" };
};

// ---------------------------------------------------------------------------
// Code blocks
// ---------------------------------------------------------------------------

const FENCE = /^ {0,3}(`{3,}|~{3,})/;

function fencedBlockAt(state: EditorState, pos: number): { from: number; to: number } | null {
  const tree = ensureSyntaxTree(state, Math.min(state.doc.length, pos + 1), 200);
  if (!tree) return null;
  for (let node: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(pos, 1); node; node = node.parent) {
    if (node.name === "FencedCode") return { from: node.from, to: node.to };
  }
  for (let node: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(pos, -1); node; node = node.parent) {
    if (node.name === "FencedCode") return { from: node.from, to: node.to };
  }
  return null;
}

export const toggleCodeBlock: Formatter = (state) => {
  const main = state.selection.main;
  const block = fencedBlockAt(state, main.head);
  if (block) {
    const first = state.doc.lineAt(block.from);
    const last = state.doc.lineAt(block.to);
    const changes: ChangeSpec[] = [];
    const closed = last.number > first.number && FENCE.test(last.text);
    if (closed) changes.push({ from: last.from - 1, to: last.to });
    changes.push({ from: first.from, to: Math.min(first.to + 1, state.doc.length) });
    const set = state.changes(changes);
    return { changes: set, selection: state.selection.map(set), userEvent: "input.format" };
  }
  const startLine = state.doc.lineAt(main.from);
  const endLine = state.doc.lineAt(main.to);
  if (main.empty && !startLine.text.trim()) {
    const insert = "```\n\n```";
    return {
      changes: { from: startLine.from, to: startLine.to, insert },
      selection: EditorSelection.cursor(startLine.from + 4),
      userEvent: "input.format",
    };
  }
  const longest = Math.max(2, ...[...state.sliceDoc(startLine.from, endLine.to).matchAll(/`{3,}/g)].map((m) => m[0].length));
  const fence = "`".repeat(longest + 1);
  const set = state.changes([
    { from: startLine.from, insert: fence + "\n" },
    { from: endLine.to, insert: "\n" + fence },
  ]);
  return {
    changes: set,
    // Caret on the opening fence so the user can type the language.
    selection: EditorSelection.cursor(startLine.from + fence.length),
    userEvent: "input.format",
  };
};

// ---------------------------------------------------------------------------
// Links
// ---------------------------------------------------------------------------

const LINK = /(!?)\[([^\]\n]*)\]\(([^)\n]*)\)/g;
const URL_LIKE = /^(?:[a-z][a-z0-9+.-]*:\/\/|mailto:|www\.)\S+$/i;

/** Find a Markdown link (not an image) around `pos` on its line. */
function linkAt(line: Line, pos: number): { from: number; to: number; text: string } | null {
  for (const match of line.text.matchAll(LINK)) {
    const from = line.from + match.index;
    const to = from + match[0].length;
    if (match[1] === "!" || pos < from || pos > to) continue;
    return { from, to, text: match[2] };
  }
  return null;
}

/** Wrap in a link, or remove the link around the cursor. */
export const toggleLink: Formatter = (state) =>
  state.changeByRange((range) => {
    const line = state.doc.lineAt(range.head);
    const existing = range.empty || state.doc.lineAt(range.from).number === state.doc.lineAt(range.to).number
      ? linkAt(line, range.head)
      : null;
    if (existing && (range.empty || (range.from >= existing.from && range.to <= existing.to))) {
      const changes = state.changes({ from: existing.from, to: existing.to, insert: existing.text });
      return { changes, range: EditorSelection.range(existing.from, existing.from + existing.text.length) };
    }
    let from = range.from;
    let to = range.to;
    if (range.empty) {
      const word = state.wordAt(range.head);
      if (word) ({ from, to } = word);
    }
    const text = state.sliceDoc(from, to);
    if (URL_LIKE.test(text.trim())) {
      const changes = state.changes({ from, to, insert: `[](${text.trim()})` });
      return { changes, range: EditorSelection.cursor(from + 1) };
    }
    const changes = state.changes({ from, to, insert: `[${text}]()` });
    const caret = text ? from + text.length + 3 : from + 1;
    return { changes, range: EditorSelection.cursor(caret) };
  });

// ---------------------------------------------------------------------------
// Clear formatting
// ---------------------------------------------------------------------------

export function stripInline(text: string): string {
  let result = text;
  let previous: string;
  do {
    previous = result;
    result = result
      .replace(/!?\[([^\]\n]*)\]\([^)\n]*\)/g, "$1")
      .replace(/(\*\*|__)(?=\S)([^\n]*?\S)\1/g, "$2")
      .replace(/~~(?=\S)([^\n]*?\S)~~/g, "$1")
      .replace(/(`+)([^`\n]*?)\1/g, (_, __, inner: string) => inner.trim())
      .replace(/\*(?=\S)([^*\n]*?\S)\*/g, "$1")
      .replace(/(?<![\p{L}\p{N}_])_(?=\S)([^_\n]*?\S)_(?![\p{L}\p{N}_])/gu, "$1");
  } while (result !== previous);
  return result;
}

function stripLinePrefix(text: string): string {
  let result = text;
  let previous: string;
  do {
    previous = result;
    result = result.replace(HEADING, "").replace(QUOTE, "").replace(LIST, "$1");
  } while (result !== previous);
  return result;
}

/**
 * Changes turning `before` into `after` when `after` only removes characters
 * (a subsequence), as minimal deletions so cursors keep their place.
 */
function deletions(offset: number, before: string, after: string): ChangeSpec[] {
  const changes: ChangeSpec[] = [];
  let j = 0;
  for (let i = 0; i < before.length; i++) {
    if (j < after.length && before[i] === after[j]) j++;
    else changes.push({ from: offset + i, to: offset + i + 1 });
  }
  return j === after.length ? changes : [{ from: offset, to: offset + before.length, insert: after }];
}

/** Remove inline and block formatting from the selection (or the current line). */
export const clearFormatting: Formatter = (state) => {
  const changes: ChangeSpec[] = [];
  const handled = new Set<number>();
  for (const range of state.selection.ranges) {
    if (range.empty) {
      const line = state.doc.lineAt(range.head);
      if (handled.has(line.number)) continue;
      handled.add(line.number);
      const next = stripInline(stripLinePrefix(line.text));
      if (next !== line.text) changes.push(...deletions(line.from, line.text, next));
      continue;
    }
    const startLine = state.doc.lineAt(range.from);
    const wholeLines = range.from === startLine.from;
    let text = state.sliceDoc(range.from, range.to);
    text = text
      .split("\n")
      .map((segment, i) => (i > 0 || wholeLines ? stripLinePrefix(segment) : segment))
      .join("\n");
    text = stripInline(text);
    const original = state.sliceDoc(range.from, range.to);
    if (text !== original) changes.push(...deletions(range.from, original, text));
  }
  if (!changes.length) return null;
  const set = state.changes(changes);
  return { changes: set, selection: state.selection.map(set), userEvent: "input.format" };
};

// ---------------------------------------------------------------------------
// Insertions
// ---------------------------------------------------------------------------

/**
 * Insert a block on its own line(s) at the main cursor, adding blank lines
 * around it when needed. `caret` is an offset inside `block`, or a range.
 */
export function insertBlock(state: EditorState, block: string, caret: number | [number, number] = block.length): TransactionSpec {
  const main = state.selection.main;
  const startLine = state.doc.lineAt(main.from);
  const endLine = state.doc.lineAt(main.to);
  const blank = (n: number) => n < 1 || n > state.doc.lines || !state.doc.line(n).text.trim();
  const replaceSelection = !main.empty;
  let from = replaceSelection ? main.from : main.head;
  let to = replaceSelection ? main.to : main.head;
  let before = "";
  let after = "";
  if (!replaceSelection && !startLine.text.trim()) {
    from = startLine.from;
    to = startLine.to;
    if (!blank(startLine.number - 1)) before = "\n";
    if (!blank(startLine.number + 1)) after = "\n";
  } else {
    const head = state.sliceDoc(startLine.from, from);
    const tail = state.sliceDoc(to, endLine.to);
    if (head.trim()) before = "\n\n";
    else if (!blank(startLine.number - 1)) before = "\n";
    if (tail.trim()) after = "\n\n";
    else if (!blank(endLine.number + 1)) after = "\n";
    if (!head.trim()) from = startLine.from;
    if (!tail.trim()) to = endLine.to;
  }
  const insert = before + block + after;
  const base = from + before.length;
  const selection = Array.isArray(caret)
    ? EditorSelection.single(base + caret[0], base + caret[1])
    : EditorSelection.single(base + caret);
  return { changes: { from, to, insert }, selection, scrollIntoView: true, userEvent: "input" };
}

export function tableSkeleton(headers: string[], rows = 2): string {
  const width = Math.max(3, ...headers.map((h) => h.length));
  const cell = (text: string) => text + " ".repeat(width - text.length);
  const line = (cells: string[]) => `| ${cells.map(cell).join(" | ")} |`;
  return [
    line(headers),
    line(headers.map(() => "-".repeat(width))),
    ...Array.from({ length: rows }, () => line(headers.map(() => ""))),
  ].join("\n");
}

/** Insert a 3x3 table (header + 2 rows) and select the first header cell. */
export function insertTable(headers: string[]): Formatter {
  return (state) => {
    const block = tableSkeleton(headers);
    return insertBlock(state, block, [2, 2 + headers[0].length]);
  };
}

/** `![alt](src)`: caret in the alt text, or in the source when text is selected. */
export const insertImage: Formatter = (state) =>
  state.changeByRange((range) => {
    const text = state.sliceDoc(range.from, range.to);
    if (text && URL_LIKE.test(text.trim())) {
      const changes = state.changes({ from: range.from, to: range.to, insert: `![](${text.trim()})` });
      return { changes, range: EditorSelection.cursor(range.from + 2) };
    }
    const changes = state.changes({ from: range.from, to: range.to, insert: `![${text}]()` });
    return { changes, range: EditorSelection.cursor(range.from + (text ? text.length + 4 : 2)) };
  });

export const insertHorizontalRule: Formatter = (state) => insertBlock(state, "---");

export const insertMathBlock: Formatter = (state) => {
  const text = state.sliceDoc(state.selection.main.from, state.selection.main.to);
  return insertBlock(state, `$$\n${text}\n$$`, 3 + text.length);
};

export function insertCallout(kind = "NOTE"): Formatter {
  return (state) => {
    const text = state.sliceDoc(state.selection.main.from, state.selection.main.to);
    const body = text ? text.split("\n").map((line) => `> ${line}`).join("\n") : "> ";
    const block = `> [!${kind}]\n${body}`;
    return insertBlock(state, block, block.length);
  };
}

export const insertMermaid: Formatter = (state) => {
  const sample = "flowchart TD\n  A[Start] --> B[End]";
  const block = "```mermaid\n" + sample + "\n```";
  return insertBlock(state, block, [11, 11 + sample.length]);
};

export const insertToc: Formatter = (state) => insertBlock(state, "[TOC]");

/** Insert a footnote reference at the cursor and its definition at the end of the document. */
export const insertFootnote: Formatter = (state) => {
  let max = 0;
  const text = state.doc.toString();
  for (const match of text.matchAll(/\[\^(\d+)\]/g)) max = Math.max(max, Number(match[1]));
  const label = `[^${max + 1}]`;
  const pos = state.selection.main.head;
  const end = state.doc.length;
  const trailing = text.endsWith("\n\n") ? "" : text.endsWith("\n") ? "\n" : "\n\n";
  const definition = `${trailing}${label}: `;
  return {
    changes: [
      { from: pos, insert: label },
      { from: end, insert: definition },
    ],
    selection: EditorSelection.cursor(end + label.length + definition.length),
    scrollIntoView: true,
    userEvent: "input",
  };
};

export function insertText(text: string): Formatter {
  return (state) => ({ ...state.replaceSelection(text), scrollIntoView: true, userEvent: "input" });
}

export function isoDate(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// ---------------------------------------------------------------------------
// Line editing helpers that CodeMirror does not provide
// ---------------------------------------------------------------------------

export const insertLineAbove: Formatter = (state) =>
  state.changeByRange((range) => {
    const line = state.doc.lineAt(range.head);
    const indent = /^\s*/.exec(line.text)![0];
    const changes = state.changes({ from: line.from, insert: indent + "\n" });
    return { changes, range: EditorSelection.cursor(line.from + indent.length) };
  });

/** Join the selected lines (or the current line with the next one). */
export const joinLines: Formatter = (state) => {
  const changes: ChangeSpec[] = [];
  const seen = new Set<number>();
  for (const range of state.selection.ranges) {
    const first = state.doc.lineAt(range.from).number;
    let last = state.doc.lineAt(range.to).number;
    if (last === first) last = first + 1;
    for (let n = first; n < last && n < state.doc.lines; n++) {
      if (seen.has(n)) continue;
      seen.add(n);
      const line = state.doc.line(n);
      const next = state.doc.line(n + 1);
      const indent = /^\s*/.exec(next.text)![0].length;
      const trailing = line.text.length - line.text.trimEnd().length;
      const sep = line.text.trim() && next.text.trim() ? " " : "";
      changes.push({ from: line.to - trailing, to: next.from + indent, insert: sep });
    }
  }
  if (!changes.length) return null;
  const set = state.changes(changes);
  return { changes: set, selection: state.selection.map(set, 1), userEvent: "input" };
};

export function transformCase(upper: boolean): Formatter {
  return (state) => {
    let changed = false;
    const spec = state.changeByRange((range) => {
      let { from, to } = range;
      if (range.empty) {
        const word = state.wordAt(range.head);
        if (!word) return { range };
        ({ from, to } = word);
      }
      const text = state.sliceDoc(from, to);
      const next = upper ? text.toUpperCase() : text.toLowerCase();
      if (next === text) return { range };
      changed = true;
      const changes = state.changes({ from, to, insert: next });
      return { changes, range: range.empty ? range : EditorSelection.range(from, from + next.length) };
    });
    return changed ? { ...spec, userEvent: "input" } : null;
  };
}
