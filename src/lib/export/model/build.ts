/**
 * Rendered Markdown DOM -> document model. Pure and synchronous: works on any
 * DOM tree that follows the vocabulary documented in `$lib/markdown/index.ts`.
 * Unknown elements degrade to their content (blocks) or text (inlines).
 */
import { tokenMarks } from "./highlight";
import type { Alignment, Block, CalloutKind, Inline, ListItem, Marks, MathData, MathNode, TableCell, TocEntry } from "./types";

const BLOCK_TAGS = new Set([
  "address", "article", "aside", "blockquote", "center", "details", "dd", "div", "dl", "dt", "fieldset", "figcaption",
  "figure", "footer", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hgroup", "hr", "li", "main", "nav", "ol", "p", "pre",
  "section", "summary", "table", "tbody", "td", "tfoot", "th", "thead", "tr", "ul", "math-block",
]);

const CALLOUT_KINDS: CalloutKind[] = ["note", "tip", "important", "warning", "caution"];

/** Maximum nesting followed when converting (hostile documents). */
const MAX_DEPTH = 64;

interface BuildState {
  footnotes: Map<string, Element>;
  /** Footnotes currently being expanded (a footnote referencing itself is not followed). */
  expanding: Set<string>;
  headings: TocEntry[];
  tocBlocks: Extract<Block, { type: "toc" }>[];
  depth: number;
}

function isElement(node: Node): node is Element {
  return node.nodeType === 1;
}

function tag(node: Element): string {
  return node.localName.toLowerCase();
}

function isBlockElement(node: Node): boolean {
  if (!isElement(node)) return false;
  const name = tag(node);
  if (BLOCK_TAGS.has(name)) return true;
  if (name === "svg") return false;
  return node.classList.contains("math-block") || node.classList.contains("mermaid-diagram");
}

/** Convert the children of a rendered `.markdown-body` element. */
export function buildBlocks(root: Element): Block[] {
  const state: BuildState = { footnotes: new Map(), expanding: new Set(), headings: [], tocBlocks: [], depth: 0 };
  for (const item of Array.from(root.querySelectorAll("section.footnotes li[id]"))) {
    state.footnotes.set(item.id, item);
  }
  const blocks = blocksOf(root, state);
  for (const toc of state.tocBlocks) toc.entries = state.headings.slice();
  return blocks;
}

// --- Blocks ---------------------------------------------------------------------

/** Blocks from mixed content: runs of inline nodes become paragraphs. */
function blocksOf(parent: Element, state: BuildState): Block[] {
  const blocks: Block[] = [];
  if (state.depth > MAX_DEPTH) {
    const text = (parent.textContent ?? "").trim();
    if (text) blocks.push({ type: "paragraph", inlines: [{ type: "text", text, marks: {} }] });
    return blocks;
  }
  state.depth++;
  let pending: Node[] = [];
  const flush = () => {
    if (pending.length === 0) return;
    const inlines = normalizeInlines(pending.flatMap((node) => inlinesOf(node, {}, state)));
    pending = [];
    if (inlines.length > 0) blocks.push(paragraph(inlines));
  };
  for (const node of Array.from(parent.childNodes)) {
    if (isBlockElement(node)) {
      flush();
      blocks.push(...blockOf(node as Element, state));
    } else if (node.nodeType === 3 || isElement(node)) {
      pending.push(node);
    }
  }
  flush();
  state.depth--;
  return blocks;
}

function paragraph(inlines: Inline[]): Block {
  const onlyImages = inlines.every((i) => i.type === "image" || (i.type === "text" && i.text.trim() === ""));
  return onlyImages && inlines.some((i) => i.type === "image")
    ? { type: "paragraph", inlines, align: "center" }
    : { type: "paragraph", inlines };
}

function blockOf(node: Element, state: BuildState): Block[] {
  const name = tag(node);
  const cls = node.classList;

  if (/^h[1-6]$/.test(name)) {
    const level = Number(name[1]);
    const inlines = normalizeInlines(inlinesOf(node, {}, state, true));
    const id = node.getAttribute("id") ?? "";
    // Only headings with an id (top-level ones) are linkable and listed in the TOC, as in the preview.
    if (id) state.headings.push({ level, text: plainText(inlines), id });
    return [{ type: "heading", level, id, inlines }];
  }
  if (name === "p") {
    const inlines = normalizeInlines(inlinesOf(node, {}, state, true));
    return inlines.length > 0 ? [paragraph(inlines)] : [];
  }
  if (name === "ul" || name === "ol") return [listOf(node, state)];
  if (name === "dl") return [defListOf(node, state)];
  if (name === "blockquote") return [{ type: "quote", blocks: blocksOf(node, state) }];
  if (name === "pre") return [codeOf(node)];
  if (name === "table") return [tableOf(node, state)];
  if (name === "hr") return cls.contains("footnotes-sep") ? [] : [{ type: "hr" }];
  if (name === "nav" && cls.contains("table-of-contents")) {
    const toc: Extract<Block, { type: "toc" }> = { type: "toc", entries: [] };
    state.tocBlocks.push(toc);
    return [toc];
  }
  if (name === "section" && cls.contains("footnotes")) return [];
  if (cls.contains("markdown-alert")) return [calloutOf(node, state)];
  if (cls.contains("math-block")) return [{ type: "math", math: mathOf(node, true) }];
  if (cls.contains("mermaid-diagram")) {
    return [{ type: "diagram", source: node.getAttribute("data-source") ?? node.textContent ?? "", svg: null }];
  }
  if (name === "dt" || name === "dd" || name === "li" || name === "tr" || name === "td" || name === "th") {
    // Stray table/list parts outside their container (raw HTML): keep the content.
    return blocksOf(node, state);
  }
  // Generic containers (div, section, figure, details...) and anything unknown.
  return blocksOf(node, state);
}

function listOf(node: Element, state: BuildState): Block {
  const ordered = tag(node) === "ol";
  const startAttr = Number.parseInt(node.getAttribute("start") ?? "1", 10);
  const items: ListItem[] = [];
  for (const child of Array.from(node.children)) {
    if (tag(child) !== "li") continue;
    let checked: boolean | null = null;
    if (child.classList.contains("task-list-item")) {
      const box = child.querySelector(":scope > input[type=checkbox], :scope > p:first-child > input[type=checkbox]");
      if (box) {
        checked = box.hasAttribute("checked");
        const next = box.nextSibling;
        if (next && next.nodeType === 3) next.textContent = (next.textContent ?? "").replace(/^\s+/, "");
        box.remove();
      }
    }
    items.push({ checked, blocks: blocksOf(child, state) });
  }
  return { type: "list", ordered, start: Number.isFinite(startAttr) ? startAttr : 1, items };
}

function defListOf(node: Element, state: BuildState): Block {
  const items: { term: Inline[]; definitions: Block[][] }[] = [];
  for (const child of Array.from(node.children)) {
    const name = tag(child);
    if (name === "dt") {
      items.push({ term: normalizeInlines(inlinesOf(child, {}, state, true)), definitions: [] });
    } else if (name === "dd") {
      if (items.length === 0) items.push({ term: [], definitions: [] });
      items[items.length - 1].definitions.push(blocksOf(child, state));
    }
  }
  return { type: "deflist", items };
}

function calloutOf(node: Element, state: BuildState): Block {
  const kind = CALLOUT_KINDS.find((k) => node.classList.contains(`markdown-alert-${k}`)) ?? "note";
  const titleEl = node.querySelector(":scope > .markdown-alert-title");
  const title = titleEl ? normalizeInlines(inlinesOf(titleEl, {}, state, true)) : [];
  titleEl?.remove();
  return { type: "callout", kind, title, blocks: blocksOf(node, state) };
}

function codeOf(node: Element): Block {
  const code = node.querySelector("code") ?? node;
  const lang = /(?:^|\s)language-([\w+#.-]+)/.exec(code.getAttribute("class") ?? "")?.[1] ?? "";
  const runs: { text: string; marks: Marks }[] = [];
  const walk = (n: Node, marks: Marks) => {
    if (n.nodeType === 3) {
      runs.push({ text: n.textContent ?? "", marks });
      return;
    }
    if (!isElement(n)) return;
    if (tag(n) === "br") {
      runs.push({ text: "\n", marks });
      return;
    }
    const token = tokenMarks(n.getAttribute("class") ?? "");
    const next = token ? { ...marks, ...token } : marks;
    for (const child of Array.from(n.childNodes)) walk(child, next);
  };
  walk(code, {});
  const lines: Inline[][] = [[]];
  for (const run of runs) {
    const parts = run.text.replace(/\r\n?/g, "\n").split("\n");
    parts.forEach((part, i) => {
      if (i > 0) lines.push([]);
      if (part !== "") lines[lines.length - 1].push({ type: "text", text: part, marks: run.marks });
    });
  }
  if (lines.length > 1 && lines[lines.length - 1].length === 0) lines.pop();
  return { type: "code", lang, lines };
}

function alignOf(cell: Element): Alignment {
  const style = cell.getAttribute("style") ?? "";
  const value = (/text-align\s*:\s*(left|center|right)/i.exec(style)?.[1] ?? cell.getAttribute("align") ?? "").toLowerCase();
  return value === "left" || value === "center" || value === "right" ? value : null;
}

function tableOf(node: Element, state: BuildState): Block {
  const rows: TableCell[][] = [];
  let headerRows = 0;
  let body = false;
  for (const tr of Array.from(node.querySelectorAll("tr"))) {
    if (tr.closest("table") !== node) continue; // nested table: its rows belong to the inner one
    const inHead = tr.parentElement !== null && tag(tr.parentElement) === "thead";
    const cells: TableCell[] = [];
    for (const cell of Array.from(tr.children)) {
      const name = tag(cell);
      if (name !== "td" && name !== "th") continue;
      cells.push({ inlines: normalizeInlines(inlinesOf(cell, {}, state, true)), align: alignOf(cell), header: name === "th" || inHead });
    }
    if (cells.length === 0) continue;
    if (inHead && !body) headerRows++;
    else body = true;
    rows.push(cells);
  }
  const width = Math.max(1, ...rows.map((r) => r.length));
  for (const row of rows) while (row.length < width) row.push({ inlines: [], align: null, header: false });
  const columns: Alignment[] = [];
  for (let c = 0; c < width; c++) columns.push(rows.find((r) => r[c].align !== null)?.[c].align ?? null);
  return { type: "table", rows, headerRows, columns };
}

// --- Math -----------------------------------------------------------------------

/** Math from a `.math-inline` / `.math-block` element (KaTeX output, MathML flavour). */
export function mathOf(node: Element, display: boolean): MathData {
  const tex = node.getAttribute("data-tex") ?? node.textContent ?? "";
  const math = node.querySelector("math");
  if (!math || node.querySelector(".katex-error, .math-error")) return { tex, mathml: null, display };
  const semantics = Array.from(math.children).find((c) => tag(c) === "semantics");
  const content = Array.from((semantics ?? math).children).filter((c) => !tag(c).startsWith("annotation"));
  if (content.length === 0) return { tex, mathml: null, display };
  const children = content.map(mathNodeOf);
  const root = children.length === 1 && children[0].tag === "mrow" ? children[0] : { tag: "mrow", attrs: {}, children };
  return { tex, mathml: root, display };
}

const MATH_TOKENS = new Set(["mi", "mn", "mo", "mtext", "ms", "mspace"]);

function mathNodeOf(el: Element): MathNode {
  const name = tag(el).replace(/^m:/, "");
  const attrs: Record<string, string> = {};
  for (const a of Array.from(el.attributes)) {
    if (a.name !== "xmlns" && !a.name.startsWith("xmlns:")) attrs[a.name] = a.value;
  }
  if (MATH_TOKENS.has(name)) return { tag: name, attrs, children: [], text: el.textContent ?? "" };
  return { tag: name, attrs, children: Array.from(el.children).map(mathNodeOf) };
}

// --- Inlines --------------------------------------------------------------------

function inlinesOf(node: Node, marks: Marks, state: BuildState, isRoot = false): Inline[] {
  if (node.nodeType === 3) {
    const text = (node.textContent ?? "").replace(/[ \t\n\r\f]+/g, " ");
    return text ? [{ type: "text", text, marks }] : [];
  }
  if (!isElement(node)) return [];
  if (state.depth > MAX_DEPTH) return [{ type: "text", text: node.textContent ?? "", marks }];
  const name = tag(node);
  const cls = node.classList;
  const children = () => {
    state.depth++;
    const out = Array.from(node.childNodes).flatMap((child) => inlinesOf(child, marks, state));
    state.depth--;
    return out;
  };
  const withMarks = (extra: Marks) => {
    state.depth++;
    const next = { ...marks, ...extra };
    const out = Array.from(node.childNodes).flatMap((child) => inlinesOf(child, next, state));
    state.depth--;
    return out;
  };

  if (isRoot) return children();
  switch (name) {
    case "strong":
    case "b":
      return withMarks({ bold: true });
    case "em":
    case "i":
    case "cite":
    case "dfn":
    case "var":
      return withMarks({ italic: true });
    case "s":
    case "del":
    case "strike":
      return withMarks({ strike: true });
    case "u":
    case "ins":
      return withMarks({ underline: true });
    case "mark":
      return withMarks({ mark: true });
    case "sub":
      return withMarks({ sub: true, sup: false });
    case "sup":
      if (cls.contains("footnote-ref")) return footnoteOf(node, marks, state);
      return withMarks({ sup: true, sub: false });
    case "kbd":
      return withMarks({ kbd: true });
    case "code":
    case "samp":
    case "tt": {
      // Inline code keeps its spaces verbatim (only newlines become spaces).
      const text = (node.textContent ?? "").replace(/\r?\n/g, " ");
      return text ? [{ type: "text", text, marks: { ...marks, code: true } }] : [];
    }
    case "br":
      return [{ type: "break" }];
    case "a": {
      const href = node.getAttribute("href") ?? "";
      const inner = children();
      if (!href || cls.contains("footnote-backref")) return cls.contains("footnote-backref") ? [] : inner;
      return [{ type: "link", href, children: inner }];
    }
    case "img": {
      const src = node.getAttribute("src") ?? "";
      const alt = node.getAttribute("alt") ?? "";
      if (!src) return alt ? [{ type: "text", text: alt, marks }] : [];
      return [{ type: "image", src, alt, title: node.getAttribute("title") ?? "" }];
    }
    case "svg": {
      if (node.closest(".markdown-alert-title")) return [];
      return [{ type: "image", src: svgDataUri(node), alt: node.getAttribute("aria-label") ?? "", title: "" }];
    }
    case "input":
      return node.getAttribute("type") === "checkbox" ? [{ type: "checkbox", checked: node.hasAttribute("checked") }] : [];
    case "math":
      return [{ type: "text", text: node.textContent ?? "", marks }];
    default:
      break;
  }
  if (cls.contains("math-inline")) return [{ type: "math", math: mathOf(node, false) }];
  if (cls.contains("math-block")) return [{ type: "math", math: mathOf(node, false) }];
  if (cls.contains("mermaid-diagram")) {
    return [{ type: "text", text: node.getAttribute("data-source") ?? "", marks: { ...marks, code: true } }];
  }
  if (isBlockElement(node)) {
    // A block element in an inline context (raw HTML in a table cell...): keep its text on its own line.
    const out = children();
    return out.length > 0 ? [...out, { type: "break" }] : out;
  }
  return children();
}

function footnoteOf(node: Element, marks: Marks, state: BuildState): Inline[] {
  const link = node.querySelector("a[href^='#']");
  const id = decodeURIComponentSafe((link?.getAttribute("href") ?? "").slice(1));
  const item = state.footnotes.get(id);
  if (!item || state.expanding.has(id)) {
    return [{ type: "text", text: node.textContent ?? "", marks: { ...marks, sup: true } }];
  }
  state.expanding.add(id);
  const clone = item.cloneNode(true) as Element;
  for (const back of Array.from(clone.querySelectorAll(".footnote-backref"))) back.remove();
  const blocks = blocksOf(clone, state);
  state.expanding.delete(id);
  return [{ type: "footnote", blocks }];
}

function decodeURIComponentSafe(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

function svgDataUri(svg: Element): string {
  const markup = new XMLSerializer().serializeToString(svg);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
}

/** Collapse whitespace across runs, trim the ends and around line breaks, merge equal runs. */
export function normalizeInlines(inlines: Inline[]): Inline[] {
  const out: Inline[] = [];
  let lastSpace = true; // at the start, leading spaces are dropped
  for (const inline of inlines) {
    if (inline.type === "text") {
      let text = inline.text;
      if (!inline.marks.code) {
        if (lastSpace) text = text.replace(/^ +/, "");
        if (text === "") continue;
        lastSpace = text.endsWith(" ");
      } else {
        lastSpace = false;
      }
      const prev = out[out.length - 1];
      if (prev && prev.type === "text" && sameMarks(prev.marks, inline.marks)) prev.text += text;
      else out.push({ type: "text", text, marks: inline.marks });
      continue;
    }
    if (inline.type === "break") {
      trimEnd(out);
      lastSpace = true;
    } else if (inline.type === "link") {
      const children = normalizeInlines(inline.children);
      if (children.length === 0) continue;
      out.push({ ...inline, children });
      lastSpace = false;
      continue;
    } else {
      lastSpace = false;
    }
    out.push(inline);
  }
  trimEnd(out);
  while (out.length > 0 && out[out.length - 1].type === "break") {
    out.pop();
    trimEnd(out);
  }
  return out;
}

function trimEnd(out: Inline[]): void {
  const last = out[out.length - 1];
  if (last && last.type === "text" && !last.marks.code) {
    last.text = last.text.replace(/ +$/, "");
    if (last.text === "") out.pop();
  }
}

function sameMarks(a: Marks, b: Marks): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)] as (keyof Marks)[]);
  for (const key of keys) if ((a[key] ?? false) !== (b[key] ?? false)) return false;
  return true;
}

/** Plain text of inlines (TOC entries, alt texts). */
export function plainText(inlines: Inline[]): string {
  let text = "";
  for (const inline of inlines) {
    if (inline.type === "text") text += inline.text;
    else if (inline.type === "link") text += plainText(inline.children);
    else if (inline.type === "break" || inline.type === "tab") text += " ";
    else if (inline.type === "math") text += inline.math.tex;
    else if (inline.type === "image") text += inline.alt;
  }
  return text.trim();
}
