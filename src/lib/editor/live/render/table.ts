/**
 * GFM table model and DOM rendering for the live preview table widget.
 *
 * The widget only knows the table's source text (possibly prefixed with
 * blockquote markers or list indentation). Cells keep the line index and the
 * column of their content so a click can be mapped back to a document position.
 */
import type { SyntaxNode } from "@lezer/common";
import { parseFragment, renderInline, type InlineRenderContext } from "./inline-dom";

export type Align = "left" | "center" | "right" | null;

export interface TableCellModel {
  /** Index of the source line (0 = header, 1 = delimiter row, 2.. = body rows). */
  line: number;
  /** Column in the ORIGINAL source line where the caret goes when clicked. */
  col: number;
  /** Cell content range inside the stripped text, or null for an empty cell. */
  from: number;
  to: number;
}

export interface TableModel {
  text: string;
  root: SyntaxNode | null;
  align: Align[];
  header: TableCellModel[];
  rows: TableCellModel[][];
}

/** Container prefix of a line: blockquote markers and indentation. */
const prefixRe = /^[ \t]*(?:>[ \t]?)*[ \t]*/;

export function linePrefixLength(line: string): number {
  return prefixRe.exec(line)?.[0].length ?? 0;
}

function parseAlign(cell: string): Align {
  const c = cell.trim();
  const left = c.startsWith(":");
  const right = c.endsWith(":");
  if (left && right) return "center";
  if (right) return "right";
  if (left) return "left";
  return null;
}

function splitDelimiterRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|")) s = s.slice(0, -1);
  return s.split("|");
}

export function buildTableModel(source: string): TableModel {
  const lines = source.split("\n");
  const prefixes = lines.map(linePrefixLength);
  const stripped = lines.map((l, i) => l.slice(prefixes[i]));
  const text = stripped.join("\n");
  const lineStarts: number[] = [];
  {
    let p = 0;
    for (const l of stripped) {
      lineStarts.push(p);
      p += l.length + 1;
    }
  }
  const lineOf = (pos: number) => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid] <= pos) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };
  const align = stripped.length > 1 ? splitDelimiterRow(stripped[1]).map(parseAlign) : [];
  const tree = parseFragment(text);
  let table: SyntaxNode | null = null;
  tree.iterate({
    enter(n) {
      if (table) return false;
      if (n.name === "Table") {
        table = n.node;
        return false;
      }
      return undefined;
    },
  });
  const model: TableModel = { text, root: table, align, header: [], rows: [] };
  if (!table) return model;

  const rowCells = (row: SyntaxNode): TableCellModel[] => {
    const line = lineOf(row.from);
    const lineFrom = lineStarts[line];
    const lineText = stripped[line];
    const delims: number[] = [];
    const cells: SyntaxNode[] = [];
    for (let c = row.firstChild; c; c = c.nextSibling) {
      if (c.name === "TableDelimiter") delims.push(c.from);
      else if (c.name === "TableCell") cells.push(c);
    }
    // Segment boundaries between pipes.
    const bounds: [number, number][] = [];
    let start = lineFrom;
    for (const d of delims) {
      bounds.push([start, d]);
      start = d + 1;
    }
    bounds.push([start, lineFrom + lineText.length]);
    const isBlank = (a: number, b: number) => text.slice(a, b).trim() === "";
    if (bounds.length > 1 && isBlank(bounds[0][0], bounds[0][1])) bounds.shift();
    if (bounds.length > 1 && isBlank(bounds[bounds.length - 1][0], bounds[bounds.length - 1][1]) && delims.length)
      bounds.pop();
    return bounds.map(([a, b]) => {
      const cell = cells.find((c) => c.from >= a && c.to <= b);
      const from = cell ? cell.from : a;
      const to = cell ? cell.to : a;
      const caret = cell ? cell.from : Math.min(b, a + 1);
      return { line, col: prefixes[line] + (caret - lineFrom), from: cell ? from : -1, to };
    });
  };

  for (let c = (table as SyntaxNode).firstChild; c; c = c.nextSibling) {
    if (c.name === "TableHeader") model.header = rowCells(c);
    else if (c.name === "TableRow") model.rows.push(rowCells(c));
  }
  return model;
}

function fillCell(el: HTMLElement, model: TableModel, cell: TableCellModel | undefined, cx: InlineRenderContext) {
  if (!cell) return;
  el.dataset.line = String(cell.line);
  el.dataset.col = String(cell.col);
  if (cell.from < 0 || !model.root) return;
  // Find the TableCell node to render its inline children.
  let node: SyntaxNode | null = model.root.resolveInner(cell.from, 1);
  while (node && node.name !== "TableCell") node = node.parent;
  if (node && node.from === cell.from) renderInline(el, node, model.text, node.from, node.to, cx);
  else el.textContent = model.text.slice(cell.from, cell.to);
}

export function renderTable(model: TableModel, cx: InlineRenderContext): HTMLTableElement {
  const table = document.createElement("table");
  table.className = "cm-lp-table";
  const columns = Math.max(model.header.length, model.align.length);
  const head = table.createTHead().insertRow();
  for (let i = 0; i < columns; i++) {
    const th = document.createElement("th");
    const a = model.align[i];
    if (a) th.style.textAlign = a;
    fillCell(th, model, model.header[i], cx);
    if (!model.header[i]) {
      th.dataset.line = "0";
      th.dataset.col = "0";
    }
    head.appendChild(th);
  }
  const body = table.createTBody();
  for (const row of model.rows) {
    const tr = body.insertRow();
    for (let i = 0; i < columns; i++) {
      const td = tr.insertCell();
      const a = model.align[i];
      if (a) td.style.textAlign = a;
      const cell = row[i];
      fillCell(td, model, cell, cx);
      if (!cell && row.length) {
        const last = row[row.length - 1];
        td.dataset.line = String(last.line);
        td.dataset.col = String(last.col);
      }
    }
  }
  return table;
}
