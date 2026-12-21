import type { OutlineItem } from "../core/types";
import type { TreeLike, TreeRow } from "./tree-nav";

/**
 * Index of the outline item whose section contains the 1-based cursor line
 * (the last heading at or above the cursor), or -1.
 */
export function currentSection(items: readonly OutlineItem[], cursorLine: number): number {
  const line0 = cursorLine - 1;
  let low = 0;
  let high = items.length - 1;
  let found = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (items[mid].line <= line0) {
      found = mid;
      low = mid + 1;
    } else high = mid - 1;
  }
  return found;
}

/** Whether item `index` has sub-headings (the next item is strictly deeper). */
export function hasChildren(items: readonly OutlineItem[], index: number): boolean {
  const next = items[index + 1];
  return next !== undefined && next.level > items[index].level;
}

/** A visible outline row, shaped as a `TreeRow` for `treeKeyAction`. */
export interface OutlineRow extends TreeRow<OutlineNode> {
  /** Index of the heading in the items list. */
  item: number;
}

export interface OutlineNode extends TreeLike {
  path: string;
  isDir: boolean;
  expanded: boolean;
  children: null;
}

/**
 * Visible rows in order: items below a collapsed ancestor are omitted.
 * `parent` is the row index of the nearest preceding heading with a lower level.
 */
export function visibleRows(items: readonly OutlineItem[], isCollapsed: (item: OutlineItem) => boolean): OutlineRow[] {
  const rows: OutlineRow[] = [];
  // Stack of open ancestors: item level and row index.
  const stack: { level: number; row: number }[] = [];
  let hiddenBelow = Infinity; // hide items deeper than this level while > hiddenBelow set
  let hiding = false;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (hiding) {
      if (item.level > hiddenBelow) continue;
      hiding = false;
    }
    while (stack.length && stack[stack.length - 1].level >= item.level) stack.pop();
    const children = hasChildren(items, i);
    const collapsed = children && isCollapsed(item);
    rows.push({
      item: i,
      node: { path: item.id, isDir: children, expanded: !collapsed, children: null },
      depth: item.level,
      parent: stack.length ? stack[stack.length - 1].row : -1,
    });
    stack.push({ level: item.level, row: rows.length - 1 });
    if (collapsed) {
      hiding = true;
      hiddenBelow = item.level;
    }
  }
  return rows;
}

/** Row index showing item `index`: itself if visible, else its collapsed visible ancestor; -1 if none. */
export function nearestVisibleRow(rows: readonly OutlineRow[], items: readonly OutlineItem[], index: number): number {
  if (index < 0 || index >= items.length) return -1;
  let found = -1;
  for (let r = 0; r < rows.length; r++) {
    if (rows[r].item > index) break;
    found = r;
  }
  // The last visible row at or before the item is the item itself or its collapsed ancestor.
  return found;
}
