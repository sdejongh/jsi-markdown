/**
 * Block-level live preview: multi-line elements replaced by block widgets
 * (tables, math blocks, Mermaid diagrams, front matter) and block previews
 * shown under revealed source (math, Mermaid, images).
 *
 * CodeMirror requires block and line-crossing decorations to come from a
 * StateField. To keep it cheap:
 *  - the scan only walks block containers (never inline content), so it is
 *    proportional to the number of blocks, not to the document size;
 *  - selection-only changes do not rescan: the candidates are kept and the
 *    decorations are rebuilt only when the set of revealed blocks changes.
 */
import { EditorSelection, EditorState, StateField, Transaction, type Range, type TransactionSpec } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet, WidgetType } from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";
import type { SyntaxNode, Tree } from "@lezer/common";
import { enclosed, isDarkTheme, liveOptions, revealField, touches, type ResolvedOptions, type SelRange } from "./state";
import { FrontMatterWidget, ImagePreviewWidget, MathBlockWidget, MermaidWidget, TableWidget, type BlockLayout } from "./widgets";
import { linePrefixLength } from "./render/table";

export type BlockKind = "table" | "math" | "mermaid" | "frontmatter";

export interface BlockCandidate {
  kind: BlockKind;
  /** Syntax node range. */
  nodeFrom: number;
  nodeTo: number;
  /** Whole-line range replaced by the widget. */
  from: number;
  to: number;
  /** Source of the whole lines (widget identity). */
  source: string;
  /** Content used by the widget (TeX, diagram source...). */
  content: string;
  /** Blockquote depth and list indentation of the block. */
  layout: BlockLayout;
}

/** Nodes whose children may contain block candidates. */
const CONTAINERS = new Set([
  "Document",
  "Blockquote",
  "BulletList",
  "OrderedList",
  "ListItem",
  "FootnoteDefinition",
]);

const CANDIDATES = new Set(["Table", "BlockMath", "FencedCode", "FrontMatter"]);

const prefixOnly = /^[ \t]*(?:>[ \t]?)*[ \t]*$/;

/** The node starts after only container prefixes on its line and ends its line. */
function lineAligned(state: EditorState, from: number, to: number): { from: number; to: number } | null {
  const start = state.doc.lineAt(from);
  if (!prefixOnly.test(state.doc.sliceString(start.from, from))) return null;
  const end = state.doc.lineAt(to);
  if (state.doc.sliceString(to, end.to).trim() !== "") return null;
  return { from: start.from, to: end.to };
}

function stripLines(text: string): string[] {
  return text.split("\n").map((l) => l.slice(linePrefixLength(l)));
}

export function fenceInfo(state: EditorState, node: SyntaxNode): string {
  const info = node.getChild("CodeInfo");
  return info ? state.doc.sliceString(info.from, info.to).trim().toLowerCase() : "";
}

function candidateFor(state: EditorState, node: SyntaxNode, opts: ResolvedOptions): BlockCandidate | null {
  let kind: BlockKind;
  switch (node.name) {
    case "Table":
      kind = "table";
      break;
    case "BlockMath":
      // Only closed blocks are rendered; an unterminated one stays source.
      if (!opts.math || node.getChildren("BlockMathMark").length < 2) return null;
      kind = "math";
      break;
    case "FencedCode":
      if (!opts.mermaid || fenceInfo(state, node) !== "mermaid") return null;
      kind = "mermaid";
      break;
    case "FrontMatter":
      kind = "frontmatter";
      break;
    default:
      return null;
  }
  const range = lineAligned(state, node.from, node.to);
  if (!range) return null;
  const source = state.doc.sliceString(range.from, range.to);
  let content = source;
  if (kind === "math") {
    const body = stripLines(source).join("\n").trim();
    content = body.replace(/^\$\$/, "").replace(/\$\$$/, "").trim();
  } else if (kind === "mermaid") {
    const lines = stripLines(source);
    lines.shift();
    const closing = node.getChildren("CodeMark");
    if (closing.length > 1 && lines.length) lines.pop();
    content = lines.join("\n");
  }
  const prefix = state.doc.sliceString(range.from, node.from);
  const quote = (prefix.match(/>/g) ?? []).length;
  const indent = prefix.replace(/^(?:[ \t]*>[ \t]?)*/, "").replace(/\t/g, "    ").length;
  return { kind, nodeFrom: node.from, nodeTo: node.to, from: range.from, to: range.to, source, content, layout: { quote, indent } };
}

/** Collect block candidates (pure, used by the field and the tests). */
export function scanBlocks(state: EditorState, tree: Tree = syntaxTree(state)): BlockCandidate[] {
  const opts = state.facet(liveOptions);
  const out: BlockCandidate[] = [];
  tree.iterate({
    enter(n) {
      const name = n.name;
      if (CONTAINERS.has(name)) return undefined;
      if (CANDIDATES.has(name)) {
        const c = candidateFor(state, n.node, opts);
        if (c) out.push(c);
      }
      return false;
    },
  });
  return out;
}

interface ImagePreview {
  lineEnd: number;
  src: string;
  alt: string;
}

/** Images whose source is revealed: their rendered preview goes under the line. */
export function revealedImages(state: EditorState, ranges: readonly SelRange[], tree: Tree): ImagePreview[] {
  const out: ImagePreview[] = [];
  if (!ranges.length) return out;
  const opts = state.facet(liveOptions);
  const seen = new Set<number>();
  for (const r of ranges) {
    for (const pos of r.from === r.to ? [r.from] : [r.from, r.to]) {
      for (const side of [-1, 1] as const) {
        let node: SyntaxNode | null = tree.resolveInner(pos, side);
        while (node && node.name !== "Image") node = node.parent;
        if (!node || seen.has(node.from)) continue;
        seen.add(node.from);
        const img = imageInfo(state, node);
        if (!img) continue;
        out.push({ lineEnd: state.doc.lineAt(node.to).to, src: opts.resolveImageUrl(img.src), alt: img.alt });
      }
    }
  }
  return out.sort((a, b) => a.lineEnd - b.lineEnd);
}

export function imageInfo(state: EditorState, node: SyntaxNode): { src: string; alt: string } | null {
  const url = node.getChild("URL");
  if (!url) return null;
  const marks = node.getChildren("LinkMark");
  const alt = marks.length > 1 ? state.doc.sliceString(marks[0].to, marks[1].from) : "";
  let src = state.doc.sliceString(url.from, url.to);
  if (src.startsWith("<") && src.endsWith(">")) src = src.slice(1, -1);
  return { src, alt };
}

function widgetFor(c: BlockCandidate, dark: boolean, preview: boolean, selected = false): WidgetType | null {
  switch (c.kind) {
    case "table":
      return preview ? null : new TableWidget(c.source, selected, c.layout);
    case "math":
      return new MathBlockWidget(c.content, preview, selected, c.layout);
    case "mermaid":
      return new MermaidWidget(c.content, dark, preview, selected, c.layout);
    case "frontmatter":
      return preview ? null : new FrontMatterWidget(c.source, selected);
  }
}

/** Build the decorations from candidates and the reveal ranges (pure). */
export function buildBlockDecorations(
  state: EditorState,
  candidates: readonly BlockCandidate[],
  ranges: readonly SelRange[],
  tree: Tree,
  dark: boolean,
): { decorations: DecorationSet; key: string; replaced: Set<number> } {
  const decos: Range<Decoration>[] = [];
  const replaced = new Set<number>();
  const keyParts: string[] = [];
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const revealed = touches(ranges, c.from, c.to);
    if (revealed) {
      keyParts.push(String(i));
      const w = widgetFor(c, dark, true);
      if (w) decos.push(Decoration.widget({ widget: w, block: true, side: 1 }).range(c.to));
    } else {
      const selected = enclosed(ranges, c.from, c.to);
      if (selected) keyParts.push(`s${i}`);
      const w = widgetFor(c, dark, false, selected);
      if (w) {
        replaced.add(c.nodeFrom);
        decos.push(Decoration.replace({ widget: w, block: true }).range(c.from, c.to));
      }
    }
  }
  for (const img of revealedImages(state, ranges, tree)) {
    // Skip images inside a block that is itself replaced.
    if (candidates.some((c) => replaced.has(c.nodeFrom) && img.lineEnd >= c.from && img.lineEnd <= c.to)) continue;
    keyParts.push(`i${img.lineEnd}:${img.src}`);
    decos.push(Decoration.widget({ widget: new ImagePreviewWidget(img.src, img.alt), block: true, side: 2 }).range(img.lineEnd));
  }
  return { decorations: Decoration.set(decos, true), key: keyParts.join(","), replaced };
}

/** Identity of the reveal-dependent part of the decorations (cheap). */
export function revealKey(
  state: EditorState,
  candidates: readonly BlockCandidate[],
  ranges: readonly SelRange[],
  tree: Tree,
): string {
  if (!ranges.length) return "";
  const parts: string[] = [];
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    if (touches(ranges, c.from, c.to)) parts.push(String(i));
    else if (enclosed(ranges, c.from, c.to)) parts.push(`s${i}`);
  }
  const replaced = candidates.filter((c) => !touches(ranges, c.from, c.to));
  for (const img of revealedImages(state, ranges, tree)) {
    if (replaced.some((c) => img.lineEnd >= c.from && img.lineEnd <= c.to)) continue;
    parts.push(`i${img.lineEnd}:${img.src}`);
  }
  return parts.join(",");
}

export interface BlockState {
  tree: Tree;
  dark: boolean;
  candidates: BlockCandidate[];
  key: string;
  decorations: DecorationSet;
  /** `nodeFrom` of candidates currently replaced by a widget. */
  replaced: Set<number>;
}

function compute(state: EditorState, prev: BlockState | null, rescan: boolean): BlockState {
  const tree = syntaxTree(state);
  const dark = isDarkTheme();
  const candidates = rescan || !prev ? scanBlocks(state, tree) : prev.candidates;
  const ranges = state.field(revealField).ranges;
  if (prev && !rescan && revealKey(state, candidates, ranges, tree) === prev.key) return prev;
  const built = buildBlockDecorations(state, candidates, ranges, tree, dark);
  return { tree, dark, candidates, key: built.key, decorations: built.decorations, replaced: built.replaced };
}

export const blockField = StateField.define<BlockState>({
  create(state) {
    return compute(state, null, true);
  },
  update(value, tr) {
    const reveal = tr.state.field(revealField);
    const prevReveal = tr.startState.field(revealField, false);
    const rescan =
      tr.docChanged ||
      syntaxTree(tr.state) !== value.tree ||
      !prevReveal ||
      reveal.generation !== prevReveal.generation ||
      tr.startState.facet(liveOptions) !== tr.state.facet(liveOptions);
    if (!rescan && reveal === prevReveal) return value;
    return compute(tr.state, value, rescan);
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.decorations),
});

/**
 * Vertical cursor motion skips over block widgets. When a keyboard motion
 * jumps from the line right after (before) a rendered block to the line right
 * before (after) it, stop inside the block instead, which reveals its source.
 */
export const enterBlocksOnVerticalMotion = EditorState.transactionFilter.of((tr): Transaction | TransactionSpec => {
  if (!tr.selection || tr.docChanged) return tr;
  // Keyboard motions ("select"), and motions of keymaps that do not annotate
  // their transactions (Vim). Pointer selections are left alone.
  const event = tr.annotation(Transaction.userEvent);
  if (event !== undefined && (!tr.isUserEvent("select") || tr.isUserEvent("select.pointer"))) return tr;
  if (tr.selection.ranges.length !== 1 || tr.startState.selection.ranges.length !== 1) return tr;
  const start = tr.startState.selection.main;
  const next = tr.selection.main;
  if (!start.empty || !next.empty) return tr;
  const value = tr.startState.field(blockField, false);
  if (!value || !value.replaced.size) return tr;
  const doc = tr.startState.doc;
  const from = doc.lineAt(start.head);
  const a = from.number;
  const b = doc.lineAt(next.head).number;
  if (Math.abs(a - b) < 2) return tr;
  for (const c of value.candidates) {
    if (!value.replaced.has(c.nodeFrom)) continue;
    const first = doc.lineAt(c.from).number;
    const last = doc.lineAt(c.to).number;
    let target = 0;
    if (b < a && a === last + 1 && b === first - 1) target = last;
    else if (b > a && a === first - 1 && b === last + 1) target = first;
    if (!target) continue;
    const line = doc.line(target);
    const pos = Math.min(line.to, line.from + (start.head - from.from));
    return {
      selection: EditorSelection.cursor(pos),
      scrollIntoView: tr.scrollIntoView,
      userEvent: tr.annotation(Transaction.userEvent),
    };
  }
  return tr;
});
