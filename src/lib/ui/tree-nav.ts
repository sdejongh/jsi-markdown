/** Keyboard navigation of the file tree (WAI-ARIA tree pattern), as pure functions. */

export interface TreeLike {
  path: string;
  isDir: boolean;
  expanded: boolean;
  children: TreeLike[] | null;
}

export interface TreeRow<T extends TreeLike> {
  node: T;
  depth: number;
  /** Index of the parent row, or -1 for top-level rows. */
  parent: number;
}

/** Visible rows of a tree (children of expanded directories), depth first. */
export function flattenTree<T extends TreeLike>(nodes: readonly T[], depth = 0, parent = -1, out: TreeRow<T>[] = []): TreeRow<T>[] {
  for (const node of nodes) {
    const index = out.length;
    out.push({ node, depth, parent });
    if (node.isDir && node.expanded && node.children) flattenTree(node.children as T[], depth + 1, index, out);
  }
  return out;
}

export type TreeKeyAction =
  | { type: "focus"; index: number }
  | { type: "expand"; index: number }
  | { type: "collapse"; index: number }
  | { type: "activate"; index: number };

/** What a key press does in the tree, or null when the key is not handled. */
export function treeKeyAction<T extends TreeLike>(rows: readonly TreeRow<T>[], index: number, key: string): TreeKeyAction | null {
  if (!rows.length) return null;
  const current = rows[index];
  switch (key) {
    case "ArrowDown":
      return { type: "focus", index: Math.min(rows.length - 1, index + 1) };
    case "ArrowUp":
      return { type: "focus", index: Math.max(0, index - 1) };
    case "Home":
      return { type: "focus", index: 0 };
    case "End":
      return { type: "focus", index: rows.length - 1 };
    case "ArrowRight":
      if (!current?.node.isDir) return null;
      if (!current.node.expanded) return { type: "expand", index };
      return rows[index + 1]?.parent === index ? { type: "focus", index: index + 1 } : null;
    case "ArrowLeft":
      if (current?.node.isDir && current.node.expanded) return { type: "collapse", index };
      return current && current.parent >= 0 ? { type: "focus", index: current.parent } : null;
    case "Enter":
    case " ":
      return current ? { type: "activate", index } : null;
    default:
      return null;
  }
}

/** Index of the next row whose name starts with `prefix` (type-ahead), searching after `from`. */
export function typeAheadIndex<T extends TreeLike>(
  rows: readonly TreeRow<T>[],
  from: number,
  prefix: string,
  name: (node: T) => string,
): number {
  const needle = prefix.toLowerCase();
  for (let i = 1; i <= rows.length; i++) {
    const index = (from + i) % rows.length;
    if (name(rows[index].node).toLowerCase().startsWith(needle)) return index;
  }
  return -1;
}
