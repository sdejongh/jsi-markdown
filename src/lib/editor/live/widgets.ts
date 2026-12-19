/**
 * Widgets of the live preview. Rules:
 *  - `eq()` compares content only, so DOM is reused while typing elsewhere;
 *  - widgets never store document positions (they go stale when a widget is
 *    reused): positions are computed at event time with `view.posAtDOM`;
 *  - nothing from the document is injected as HTML.
 */
import { EditorView, WidgetType } from "@codemirror/view";
import { liveOptions } from "./state";
import { fillMath } from "./render/math";
import { diagramHeight, fillDiagram, peekDiagram, renderDiagram } from "./render/mermaid";
import { buildTableModel, linePrefixLength, renderTable } from "./render/table";

const LINE_HEIGHT = 26;

/** Container context of a block widget: blockquote depth and list indentation (columns). */
export interface BlockLayout {
  quote: number;
  indent: number;
}

export function sameLayout(a: BlockLayout | undefined, b: BlockLayout | undefined): boolean {
  return (a?.quote ?? 0) === (b?.quote ?? 0) && (a?.indent ?? 0) === (b?.indent ?? 0);
}

/** Draw the quote rules / list indentation of the lines a block widget replaces. */
function applyLayout(dom: HTMLElement, layout: BlockLayout | undefined): HTMLElement {
  const quote = layout?.quote ?? 0;
  const indent = layout?.indent ?? 0;
  if (quote || indent) {
    dom.classList.add("cm-lp-block-nested");
    dom.style.setProperty("--lp-quote-depth", String(quote));
    dom.style.setProperty("--lp-block-indent", `${indent}ch`);
    if (quote) dom.classList.add("cm-lp-block-in-quote");
  }
  return dom;
}

/** Widgets fully inside a selection get this class (native selection is hidden inside widgets). */
function markSelected(dom: HTMLElement, selected: boolean): HTMLElement {
  dom.classList.toggle("cm-lp-selected", selected);
  return dom;
}

function measureLater(view: EditorView) {
  view.requestMeasure();
}

/* ------------------------------------------------------------------ */
/* Images                                                              */
/* ------------------------------------------------------------------ */

const imageSizes = new Map<string, { w: number; h: number }>();

function buildImage(view: EditorView, src: string, alt: string, block: boolean): HTMLElement {
  const wrap = document.createElement(block ? "div" : "span");
  wrap.className = block ? "cm-lp-image cm-lp-image-block" : "cm-lp-image";
  const img = document.createElement("img");
  img.alt = alt;
  img.draggable = false;
  img.decoding = "async";
  const known = imageSizes.get(src);
  if (known) {
    img.width = known.w;
    img.height = known.h;
  }
  img.addEventListener("load", () => {
    if (!imageSizes.has(src) && img.naturalWidth) {
      imageSizes.set(src, { w: img.naturalWidth, h: img.naturalHeight });
      measureLater(view);
    }
  });
  img.addEventListener("error", () => {
    wrap.classList.add("cm-lp-image-broken");
    img.remove();
    const icon = document.createElement("span");
    icon.className = "cm-lp-image-broken-icon";
    icon.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    label.className = "cm-lp-image-broken-label";
    label.textContent = alt || src;
    label.title = src;
    wrap.append(icon, label);
    measureLater(view);
  });
  img.src = src;
  if (alt) wrap.title = alt;
  wrap.appendChild(img);
  return wrap;
}

function imageHeight(src: string, view?: EditorView): number {
  const s = imageSizes.get(src);
  if (!s) return -1;
  const width = view ? view.contentDOM.clientWidth - 16 : 700;
  return s.w > width ? Math.round((s.h * width) / s.w) : s.h;
}

/** An image rendered in place of its `![alt](src)` syntax. */
export class ImageWidget extends WidgetType {
  constructor(
    readonly src: string,
    readonly alt: string,
    /** Shares its line with text: rendered smaller. */
    readonly inText = false,
    readonly selected = false,
  ) {
    super();
  }
  eq(other: ImageWidget) {
    return other.src === this.src && other.alt === this.alt && other.inText === this.inText && other.selected === this.selected;
  }
  toDOM(view: EditorView) {
    const el = buildImage(view, this.src, this.alt, false);
    if (this.inText) el.classList.add("cm-lp-image-in-text");
    return markSelected(el, this.selected);
  }
  updateDOM(dom: HTMLElement, _view: EditorView, from: ImageWidget): boolean {
    if (from.src !== this.src || from.alt !== this.alt || from.inText !== this.inText) return false;
    markSelected(dom, this.selected);
    return true;
  }
  ignoreEvent(e: Event) {
    // Let the editor place the caret (which reveals the source), but not start drags.
    return e.type === "dragstart";
  }
}

/** Image preview shown under a line whose image source is being edited. */
export class ImagePreviewWidget extends WidgetType {
  constructor(
    readonly src: string,
    readonly alt: string,
  ) {
    super();
  }
  eq(other: ImagePreviewWidget) {
    return other.src === this.src && other.alt === this.alt;
  }
  toDOM(view: EditorView) {
    return buildImage(view, this.src, this.alt, true);
  }
  get estimatedHeight() {
    const h = imageHeight(this.src);
    return h > 0 ? h + 12 : 120;
  }
  ignoreEvent(e: Event) {
    // The editor handles the right click (image menu); everything else stays with the preview.
    return e.type !== "contextmenu";
  }
}

/* ------------------------------------------------------------------ */
/* Math                                                                */
/* ------------------------------------------------------------------ */

export class MathWidget extends WidgetType {
  constructor(
    readonly tex: string,
    readonly display: boolean,
    readonly selected = false,
  ) {
    super();
  }
  eq(other: MathWidget) {
    return other.tex === this.tex && other.display === this.display && other.selected === this.selected;
  }
  toDOM(view: EditorView) {
    const el = document.createElement("span");
    el.className = this.display ? "cm-lp-math cm-lp-math-display-inline" : "cm-lp-math cm-lp-math-inline";
    fillMath(el, this.tex, this.display, () => measureLater(view));
    return markSelected(el, this.selected);
  }
  updateDOM(dom: HTMLElement, _view: EditorView, from: MathWidget): boolean {
    if (from.tex !== this.tex || from.display !== this.display) return false;
    markSelected(dom, this.selected);
    return true;
  }
  ignoreEvent() {
    return false;
  }
}

/** A `$$...$$` block rendered with KaTeX (replaces the source lines, or previews them). */
export class MathBlockWidget extends WidgetType {
  constructor(
    readonly tex: string,
    readonly preview: boolean,
    readonly selected = false,
    readonly layout?: BlockLayout,
  ) {
    super();
  }
  eq(other: MathBlockWidget) {
    return (
      other.tex === this.tex && other.preview === this.preview && other.selected === this.selected && sameLayout(other.layout, this.layout)
    );
  }
  toDOM(view: EditorView) {
    const el = document.createElement("div");
    el.className = this.preview ? "cm-lp-math-block cm-lp-preview" : "cm-lp-math-block";
    const inner = document.createElement("div");
    inner.className = "cm-lp-math";
    el.appendChild(inner);
    fillMath(inner, this.tex, true, () => measureLater(view));
    return applyLayout(markSelected(el, this.selected), this.layout);
  }
  updateDOM(dom: HTMLElement, view: EditorView, from: MathBlockWidget): boolean {
    if (from.preview !== this.preview || !sameLayout(from.layout, this.layout)) return false;
    const inner = dom.firstElementChild as HTMLElement | null;
    if (!inner) return false;
    markSelected(dom, this.selected);
    if (from.tex !== this.tex) fillMath(inner, this.tex, true, () => measureLater(view));
    return true;
  }
  get estimatedHeight() {
    const lines = this.tex.split("\n").length;
    return Math.max(48, lines * 28 + 16);
  }
  ignoreEvent() {
    return this.preview;
  }
}

/* ------------------------------------------------------------------ */
/* Mermaid                                                             */
/* ------------------------------------------------------------------ */

const PREVIEW_DEBOUNCE = 350;

export class MermaidWidget extends WidgetType {
  constructor(
    readonly source: string,
    readonly dark: boolean,
    readonly preview: boolean,
    readonly selected = false,
    readonly layout?: BlockLayout,
  ) {
    super();
  }
  eq(other: MermaidWidget) {
    return (
      other.source === this.source &&
      other.dark === this.dark &&
      other.preview === this.preview &&
      other.selected === this.selected &&
      sameLayout(other.layout, this.layout)
    );
  }
  toDOM(view: EditorView) {
    const el = document.createElement("div");
    el.className = this.preview ? "cm-lp-diagram cm-lp-preview" : "cm-lp-diagram";
    const inner = document.createElement("div");
    inner.className = "cm-lp-diagram-body";
    el.appendChild(inner);
    this.fill(inner, view, false);
    return applyLayout(markSelected(el, this.selected), this.layout);
  }
  private fill(inner: HTMLElement, view: EditorView, debounce: boolean) {
    const hit = peekDiagram(this.source, this.dark);
    if (hit) {
      fillDiagram(inner, hit);
      return;
    }
    if (!inner.firstChild) {
      inner.classList.add("cm-lp-diagram-pending");
      const h = diagramHeight(this.source);
      inner.style.minHeight = `${h > 0 ? h : 120}px`;
    }
    const token = String(Math.random());
    inner.dataset.token = token;
    const run = () => {
      if (inner.dataset.token !== token) return;
      renderDiagram(this.source, this.dark).then((r) => {
        if (inner.dataset.token !== token) return;
        inner.style.minHeight = "";
        fillDiagram(inner, r);
        measureLater(view);
      });
    };
    if (debounce) setTimeout(run, PREVIEW_DEBOUNCE);
    else run();
  }
  updateDOM(dom: HTMLElement, view: EditorView, from: MermaidWidget): boolean {
    if (from.preview !== this.preview || !sameLayout(from.layout, this.layout)) return false;
    const inner = dom.firstElementChild as HTMLElement | null;
    if (!inner) return false;
    markSelected(dom, this.selected);
    // Keep showing the previous diagram while the new source is rendered.
    if (from.source !== this.source || from.dark !== this.dark) this.fill(inner, view, true);
    return true;
  }
  get estimatedHeight() {
    const h = diagramHeight(this.source);
    return h > 0 ? h + 24 : 160;
  }
  ignoreEvent() {
    return this.preview;
  }
}

/* ------------------------------------------------------------------ */
/* Tables                                                              */
/* ------------------------------------------------------------------ */

export class TableWidget extends WidgetType {
  constructor(
    readonly source: string,
    readonly selected = false,
    readonly layout?: BlockLayout,
  ) {
    super();
  }
  eq(other: TableWidget) {
    return other.source === this.source && other.selected === this.selected && sameLayout(other.layout, this.layout);
  }
  updateDOM(dom: HTMLElement, _view: EditorView, from: TableWidget): boolean {
    if (from.source !== this.source) return false;
    markSelected(dom, this.selected);
    return true;
  }
  toDOM(view: EditorView) {
    const wrap = document.createElement("div");
    wrap.className = "cm-lp-table-wrap";
    const opts = view.state.facet(liveOptions);
    const model = buildTableModel(this.source);
    wrap.appendChild(renderTable(model, { math: opts.math, onAsync: () => measureLater(view) }));
    wrap.addEventListener("mousedown", (e) => onTableMouseDown(view, wrap, e));
    return applyLayout(markSelected(wrap, this.selected), this.layout);
  }
  get estimatedHeight() {
    const rows = this.source.split("\n").length - 1;
    return rows * 33 + 12;
  }
  ignoreEvent(e: Event) {
    return e.type === "mousedown" || e.type === "click";
  }
}

function onTableMouseDown(view: EditorView, wrap: HTMLElement, e: MouseEvent) {
  if (e.button !== 0) return;
  const target = e.target as HTMLElement;
  const opts = view.state.facet(liveOptions);
  const link = target.closest<HTMLElement>(".cm-lp-link");
  if (link && (e.ctrlKey || e.metaKey) && link.dataset.href) {
    e.preventDefault();
    opts.openLink(link.dataset.href);
    return;
  }
  const cell = target.closest<HTMLElement>("td, th");
  e.preventDefault();
  const base = view.posAtDOM(wrap);
  const doc = view.state.doc;
  const first = doc.lineAt(base);
  let pos = base;
  if (cell && cell.dataset.line) {
    const n = Math.min(doc.lines, first.number + Number(cell.dataset.line));
    const line = doc.line(n);
    const col = Number(cell.dataset.col ?? 0);
    pos = Math.min(line.to, line.from + col);
  } else {
    pos = first.from + linePrefixLength(first.text);
  }
  view.dispatch({ selection: { anchor: pos }, scrollIntoView: false, userEvent: "select.pointer" });
  view.focus();
}

/* ------------------------------------------------------------------ */
/* Front matter                                                        */
/* ------------------------------------------------------------------ */

export class FrontMatterWidget extends WidgetType {
  constructor(
    readonly source: string,
    readonly selected = false,
  ) {
    super();
  }
  eq(other: FrontMatterWidget) {
    return other.source === this.source && other.selected === this.selected;
  }
  updateDOM(dom: HTMLElement, _view: EditorView, from: FrontMatterWidget): boolean {
    if (from.source !== this.source) return false;
    markSelected(dom, this.selected);
    return true;
  }
  toDOM() {
    const el = document.createElement("div");
    el.className = "cm-lp-frontmatter";
    const lines = this.source.split("\n").slice(1, -1);
    let current: HTMLElement | null = null;
    for (const line of lines) {
      if (!line.trim()) continue;
      const m = /^([^\s:#][^:]*):(?:\s+(.*)|$)/.exec(line);
      if (m && !/^\s/.test(line)) {
        const key = document.createElement("span");
        key.className = "cm-lp-fm-key";
        key.textContent = m[1];
        const value = document.createElement("span");
        value.className = "cm-lp-fm-value";
        value.textContent = (m[2] ?? "").trim();
        el.append(key, value);
        current = value;
      } else if (current) {
        const text = line.trim().replace(/^-\s+/, "");
        current.textContent = current.textContent ? `${current.textContent}, ${text}` : text;
      } else {
        const raw = document.createElement("span");
        raw.className = "cm-lp-fm-raw";
        raw.textContent = line;
        el.append(raw);
      }
    }
    return markSelected(el, this.selected);
  }
  get estimatedHeight() {
    return Math.max(1, this.source.split("\n").length - 2) * 20 + 18;
  }
  ignoreEvent() {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Small inline widgets                                                */
/* ------------------------------------------------------------------ */

export class CheckboxWidget extends WidgetType {
  constructor(readonly checked: boolean) {
    super();
  }
  eq(other: CheckboxWidget) {
    return other.checked === this.checked;
  }
  toDOM(view: EditorView) {
    const box = document.createElement("span");
    box.className = this.checked ? "cm-lp-checkbox cm-lp-checked" : "cm-lp-checkbox";
    box.setAttribute("role", "checkbox");
    box.setAttribute("aria-checked", String(this.checked));
    box.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      toggleCheckboxAt(view, view.posAtDOM(box));
      // Keep keyboard shortcuts (undo...) working after a click.
      if (!view.hasFocus) view.focus();
    });
    return box;
  }
  ignoreEvent() {
    return true;
  }
}

/** Toggle the `[ ]` / `[x]` task marker starting at `pos`. Returns true if the document changed. */
export function toggleCheckboxAt(view: EditorView, pos: number): boolean {
  if (view.state.readOnly) return false;
  const text = view.state.doc.sliceString(pos, pos + 3);
  if (!/^\[[ xX]\]$/.test(text)) return false;
  const checked = text[1] !== " ";
  view.dispatch({
    changes: { from: pos + 1, to: pos + 2, insert: checked ? " " : "x" },
    userEvent: "input.toggle",
  });
  return true;
}

export class CodeLabelWidget extends WidgetType {
  constructor(readonly lang: string) {
    super();
  }
  eq(other: CodeLabelWidget) {
    return other.lang === this.lang;
  }
  toDOM() {
    const el = document.createElement("span");
    el.className = "cm-lp-code-lang";
    el.textContent = this.lang;
    return el;
  }
  ignoreEvent() {
    return false;
  }
}

export const CALLOUT_TYPES = ["note", "tip", "important", "warning", "caution"] as const;

/** Lucide-style icons (static, trusted markup). */
const CALLOUT_ICONS: Record<string, string> = {
  note: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  tip: '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/>',
  important:
    '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M12 7v4"/><path d="M12 15h.01"/>',
  warning:
    '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  caution:
    '<path d="M7.86 2h8.28L22 7.86v8.28L16.14 22H7.86L2 16.14V7.86z"/><path d="M12 8v4"/><path d="M12 16h.01"/>',
};

export function calloutKind(type: string): string {
  const t = type.toLowerCase();
  if ((CALLOUT_TYPES as readonly string[]).includes(t)) return t;
  // Obsidian-style aliases.
  if (t === "info" || t === "todo" || t === "abstract" || t === "summary" || t === "quote") return "note";
  if (t === "hint" || t === "success" || t === "check" || t === "done" || t === "example") return "tip";
  if (t === "question" || t === "help" || t === "faq") return "important";
  if (t === "attention" || t === "bug") return "warning";
  if (t === "danger" || t === "error" || t === "failure" || t === "fail") return "caution";
  return "note";
}

export class CalloutIconWidget extends WidgetType {
  constructor(
    readonly type: string,
    readonly title: string | null,
  ) {
    super();
  }
  eq(other: CalloutIconWidget) {
    return other.type === this.type && other.title === this.title;
  }
  toDOM() {
    const el = document.createElement("span");
    el.className = "cm-lp-callout-icon";
    const kind = calloutKind(this.type);
    el.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${CALLOUT_ICONS[kind]}</svg>`;
    if (this.title !== null) {
      const label = document.createElement("span");
      label.className = "cm-lp-callout-default-title";
      label.textContent = this.title;
      el.appendChild(label);
    }
    return el;
  }
  ignoreEvent() {
    return false;
  }
}

export class TextWidget extends WidgetType {
  constructor(
    readonly text: string,
    readonly className: string,
  ) {
    super();
  }
  eq(other: TextWidget) {
    return other.text === this.text && other.className === this.className;
  }
  toDOM() {
    const el = document.createElement("span");
    el.className = this.className;
    el.textContent = this.text;
    return el;
  }
  ignoreEvent() {
    return false;
  }
}

export { LINE_HEIGHT };
