/**
 * Line diff between two texts, grouped in hunks with a few lines of context.
 * Pure and dependency-free: used to show unsaved changes before closing a document.
 */

export interface DiffLine {
  kind: "same" | "add" | "del";
  text: string;
  /** 1-based line number in the old text (null for added lines). */
  oldLine: number | null;
  /** 1-based line number in the new text (null for removed lines). */
  newLine: number | null;
}

export interface TextDiff {
  /** Changed regions, each surrounded by context lines. */
  hunks: DiffLine[][];
  added: number;
  removed: number;
  /** Hunks were dropped to respect `maxLines`. */
  truncated: boolean;
}

export interface DiffOptions {
  /** Unchanged lines kept around each change. Default 3. */
  context?: number;
  /** Maximum number of lines returned over all hunks. Default 2000. */
  maxLines?: number;
}

/** Above this many cells the changed region is shown as "all removed, all added". */
const MAX_CELLS = 16_000_000;

function toLines(text: string): string[] {
  return text === "" ? [] : text.split("\n");
}

/** Edit script of the region between the common prefix and suffix. */
function editScript(a: string[], b: string[]): ("same" | "add" | "del")[] {
  const n = a.length;
  const m = b.length;
  const ops: ("same" | "add" | "del")[] = [];
  if (n === 0 || m === 0 || n * m > MAX_CELLS) {
    for (let i = 0; i < n; i++) ops.push("del");
    for (let j = 0; j < m; j++) ops.push("add");
    return ops;
  }
  // lcs[i * w + j] = length of the longest common subsequence of a[i..] and b[j..].
  const w = m + 1;
  // Lengths never exceed the shorter side: 16 bits are enough for all but huge regions.
  const lcs = Math.min(n, m) < 0xffff ? new Uint16Array((n + 1) * w) : new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i * w + j] = a[i] === b[j] ? lcs[(i + 1) * w + j + 1] + 1 : Math.max(lcs[(i + 1) * w + j], lcs[i * w + j + 1]);
    }
  }
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push("same");
      i++;
      j++;
    } else if (lcs[(i + 1) * w + j] >= lcs[i * w + j + 1]) {
      ops.push("del");
      i++;
    } else {
      ops.push("add");
      j++;
    }
  }
  for (; i < n; i++) ops.push("del");
  for (; j < m; j++) ops.push("add");
  return ops;
}

export function diffLines(before: string, after: string, options: DiffOptions = {}): TextDiff {
  const context = Math.max(0, options.context ?? 3);
  const maxLines = options.maxLines ?? 2000;
  const a = toLines(before);
  const b = toLines(after);

  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < a.length - prefix && suffix < b.length - prefix && a[a.length - 1 - suffix] === b[b.length - 1 - suffix]) suffix++;

  const ops = editScript(a.slice(prefix, a.length - suffix), b.slice(prefix, b.length - suffix));

  // Every line of the changed region, numbered; the prefix and suffix only feed the context.
  const lines: DiffLine[] = [];
  let oldLine = prefix;
  let newLine = prefix;
  let added = 0;
  let removed = 0;
  for (const kind of ops) {
    if (kind === "same") lines.push({ kind, text: a[oldLine], oldLine: ++oldLine, newLine: ++newLine });
    else if (kind === "del") {
      lines.push({ kind, text: a[oldLine], oldLine: ++oldLine, newLine: null });
      removed++;
    } else {
      lines.push({ kind, text: b[newLine], oldLine: null, newLine: ++newLine });
      added++;
    }
  }
  if (added === 0 && removed === 0) return { hunks: [], added, removed, truncated: false };

  const lead: DiffLine[] = [];
  for (let k = Math.max(0, prefix - context); k < prefix; k++) lead.push({ kind: "same", text: a[k], oldLine: k + 1, newLine: k + 1 });
  const trail: DiffLine[] = [];
  for (let k = 0; k < Math.min(context, suffix); k++) {
    trail.push({ kind: "same", text: a[a.length - suffix + k], oldLine: a.length - suffix + k + 1, newLine: b.length - suffix + k + 1 });
  }
  const all = [...lead, ...lines, ...trail];

  // Keep each change with `context` lines around it; split where the gap is larger.
  const keep = new Uint8Array(all.length);
  all.forEach((line, index) => {
    if (line.kind === "same") return;
    for (let k = Math.max(0, index - context); k <= Math.min(all.length - 1, index + context); k++) keep[k] = 1;
  });
  const hunks: DiffLine[][] = [];
  let current: DiffLine[] | null = null;
  let count = 0;
  let truncated = false;
  for (let index = 0; index < all.length; index++) {
    if (!keep[index]) {
      current = null;
      continue;
    }
    if (count >= maxLines) {
      truncated = true;
      break;
    }
    if (!current) hunks.push((current = []));
    current.push(all[index]);
    count++;
  }
  return { hunks, added, removed, truncated };
}
