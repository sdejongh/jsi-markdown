/** GFM table alignment ("format table"): pure functions. */
import type { EditorState, TransactionSpec } from "@codemirror/state";

type Align = "left" | "center" | "right" | "none";

const DELIMITER_CELL = /^\s*:?-+:?\s*$/;

/** Display width of a string: wide (CJK, fullwidth, emoji) characters count as 2 columns. */
export function displayWidth(text: string): number {
  let width = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    if (code < 0x20 || (code >= 0x300 && code < 0x370) || code === 0x200d || (code >= 0xfe00 && code <= 0xfe0f)) continue; // control, combining, ZWJ, variation selectors
    width += isWide(code) ? 2 : 1;
  }
  return width;
}

function isWide(code: number): boolean {
  return (
    (code >= 0x1100 && code <= 0x115f) ||
    (code >= 0x2e80 && code <= 0x303e) ||
    (code >= 0x3041 && code <= 0x33ff) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0xa000 && code <= 0xa4cf) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe30 && code <= 0xfe4f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) ||
    (code >= 0x1f300 && code <= 0x1f64f) ||
    (code >= 0x1f900 && code <= 0x1f9ff) ||
    (code >= 0x20000 && code <= 0x3fffd)
  );
}

/** Split a table row into trimmed cells, honouring `\|` escapes and code spans. */
export function splitRow(line: string): string[] {
  let text = line.trim();
  if (text.startsWith("|")) text = text.slice(1);
  const cells: string[] = [];
  let current = "";
  let codeRun = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\\" && i + 1 < text.length) {
      current += ch + text[i + 1];
      i++;
      continue;
    }
    if (ch === "`") {
      let n = 1;
      while (text[i + n] === "`") n++;
      if (codeRun === 0) codeRun = n;
      else if (codeRun === n) codeRun = 0;
      current += "`".repeat(n);
      i += n - 1;
      continue;
    }
    if (ch === "|" && codeRun === 0) {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  // A trailing pipe leaves an empty last segment that is not a cell.
  if (current.trim() || !line.trim().endsWith("|")) cells.push(current.trim());
  return cells;
}

export function isDelimiterRow(line: string): boolean {
  if (!line.includes("-")) return false;
  const cells = splitRow(line);
  return cells.length > 0 && cells.every((cell) => DELIMITER_CELL.test(cell));
}

function alignOf(cell: string): Align {
  const left = cell.startsWith(":");
  const right = cell.endsWith(":");
  return left && right ? "center" : right ? "right" : left ? "left" : "none";
}

function pad(text: string, width: number, align: Align): string {
  const missing = width - displayWidth(text);
  if (missing <= 0) return text;
  if (align === "right") return " ".repeat(missing) + text;
  if (align === "center") {
    const left = Math.floor(missing / 2);
    return " ".repeat(left) + text + " ".repeat(missing - left);
  }
  return text + " ".repeat(missing);
}

function delimiter(width: number, align: Align): string {
  switch (align) {
    case "left":
      return ":" + "-".repeat(width - 1);
    case "right":
      return "-".repeat(width - 1) + ":";
    case "center":
      return ":" + "-".repeat(width - 2) + ":";
    default:
      return "-".repeat(width);
  }
}

/** Format table lines (header, delimiter, rows). Returns null when not a table. */
export function formatTableLines(lines: string[]): string[] | null {
  if (lines.length < 2 || !isDelimiterRow(lines[1])) return null;
  const indent = /^\s*/.exec(lines[0])![0];
  const rows = lines.map(splitRow);
  const columns = Math.max(...rows.map((row) => row.length));
  const aligns: Align[] = Array.from({ length: columns }, (_, i) => alignOf(rows[1][i] ?? ""));
  const widths = Array.from({ length: columns }, (_, i) => {
    let width = aligns[i] === "center" ? 5 : 3;
    rows.forEach((row, r) => {
      if (r !== 1) width = Math.max(width, displayWidth(row[i] ?? ""));
    });
    return width;
  });
  return rows.map((row, r) => {
    const cells = widths.map((width, i) =>
      r === 1 ? delimiter(width, aligns[i]) : pad(row[i] ?? "", width, r === 0 && aligns[i] === "none" ? "left" : aligns[i]),
    );
    return `${indent}| ${cells.join(" | ")} |`;
  });
}

/** Line range (1-based, inclusive) of the table around `lineNumber`, or null. */
export function tableRangeAt(state: EditorState, lineNumber: number): { first: number; last: number } | null {
  const isRow = (n: number) => n >= 1 && n <= state.doc.lines && state.doc.line(n).text.includes("|");
  if (!isRow(lineNumber)) return null;
  let first = lineNumber;
  let last = lineNumber;
  while (isRow(first - 1)) first--;
  while (isRow(last + 1)) last++;
  // The header is the line just above the delimiter row.
  for (let n = first; n < last; n++) {
    if (isDelimiterRow(state.doc.line(n + 1).text)) {
      if (n <= lineNumber) return { first: n, last };
      break;
    }
  }
  return null;
}

/** Align the table under the main cursor. Null when there is none or it is already aligned. */
export function formatTable(state: EditorState): TransactionSpec | null {
  const head = state.selection.main.head;
  const range = tableRangeAt(state, state.doc.lineAt(head).number);
  if (!range) return null;
  const from = state.doc.line(range.first).from;
  const to = state.doc.line(range.last).to;
  const lines = state.sliceDoc(from, to).split("\n");
  const formatted = formatTableLines(lines);
  if (!formatted) return null;
  const insert = formatted.join("\n");
  if (insert === lines.join("\n")) return null;

  // Keep the caret in the same cell.
  const line = state.doc.lineAt(head);
  const before = line.text.slice(0, head - line.from);
  const cellIndex = splitRow(before + "x").length - 1;
  const lineIndex = line.number - range.first;
  const target = formatted[lineIndex];
  let pos = 0;
  for (let i = 0, seen = -1; i < target.length; i++) {
    if (target[i] === "|" && target[i - 1] !== "\\") {
      seen++;
      if (seen === cellIndex) {
        pos = i + 2;
        break;
      }
    }
  }
  let lineStart = from;
  for (let i = 0; i < lineIndex; i++) lineStart += formatted[i].length + 1;
  return {
    changes: { from, to, insert },
    selection: { anchor: Math.min(lineStart + pos, lineStart + target.length) },
    userEvent: "input.format",
  };
}
