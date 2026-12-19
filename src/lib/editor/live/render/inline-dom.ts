/**
 * Safe DOM rendering of small Markdown fragments (table cells) straight from
 * a Lezer syntax tree: elements are created with `createElement` and text with
 * `textContent`, document HTML is never injected.
 */
import { parser as commonmark, GFM, Subscript, Superscript } from "@lezer/markdown";
import type { SyntaxNode, Tree } from "@lezer/common";
import { parserExtensions } from "../parser";
import { fillMath } from "./math";

/** A parser configured like the editor's language, for standalone fragments. */
export const fragmentParser = commonmark.configure([GFM, Subscript, Superscript, parserExtensions]);

export function parseFragment(text: string): Tree {
  return fragmentParser.parse(text);
}

export interface InlineRenderContext {
  math: boolean;
  /** Called when asynchronously rendered content changed size. */
  onAsync?: () => void;
}

const SIMPLE_TAGS: Record<string, string> = {
  Emphasis: "em",
  StrongEmphasis: "strong",
  Strikethrough: "s",
  Highlight: "mark",
  Superscript: "sup",
  Subscript: "sub",
};

const MARK_NODES = new Set([
  "EmphasisMark",
  "StrikethroughMark",
  "HighlightMark",
  "SuperscriptMark",
  "SubscriptMark",
  "CodeMark",
  "LinkMark",
  "QuoteMark",
  "HeaderMark",
]);

function appendText(parent: HTMLElement, text: string) {
  if (text) parent.appendChild(document.createTextNode(text));
}

function childrenOf(node: SyntaxNode): SyntaxNode[] {
  const out: SyntaxNode[] = [];
  for (let c = node.firstChild; c; c = c.nextSibling) out.push(c);
  return out;
}

/** Render the content of `node` between `from` and `to` into `parent`. */
export function renderInline(
  parent: HTMLElement,
  node: SyntaxNode,
  text: string,
  from: number,
  to: number,
  cx: InlineRenderContext,
): void {
  let pos = from;
  for (const child of childrenOf(node)) {
    if (child.to <= from || child.from >= to) continue;
    if (child.from > pos) appendText(parent, text.slice(pos, child.from));
    renderNode(parent, child, text, cx);
    pos = Math.max(pos, child.to);
  }
  if (pos < to) appendText(parent, text.slice(pos, to));
}

function renderNode(parent: HTMLElement, node: SyntaxNode, text: string, cx: InlineRenderContext): void {
  const name = node.name;
  if (MARK_NODES.has(name)) return;
  const tag = SIMPLE_TAGS[name];
  if (tag) {
    const el = document.createElement(tag);
    renderInline(el, node, text, node.from, node.to, cx);
    parent.appendChild(el);
    return;
  }
  switch (name) {
    case "InlineCode": {
      const el = document.createElement("code");
      const marks = node.getChildren("CodeMark");
      const a = marks.length ? marks[0].to : node.from;
      const b = marks.length > 1 ? marks[marks.length - 1].from : node.to;
      el.textContent = text.slice(a, b).trim() || text.slice(a, b);
      parent.appendChild(el);
      return;
    }
    case "Link": {
      const el = document.createElement("span");
      el.className = "cm-lp-link";
      const marks = node.getChildren("LinkMark");
      const a = marks.length ? marks[0].to : node.from;
      const b = marks.length > 1 ? marks[1].from : node.to;
      const url = node.getChild("URL");
      if (url) el.dataset.href = text.slice(url.from, url.to);
      renderInline(el, node, text, a, b, cx);
      parent.appendChild(el);
      return;
    }
    case "Image": {
      const el = document.createElement("span");
      el.className = "cm-lp-image-alt";
      const marks = node.getChildren("LinkMark");
      const a = marks.length ? marks[0].to : node.from;
      const b = marks.length > 1 ? marks[1].from : node.to;
      el.textContent = text.slice(a, b);
      parent.appendChild(el);
      return;
    }
    case "Autolink":
    case "URL": {
      const el = document.createElement("span");
      el.className = "cm-lp-link";
      const url = name === "URL" ? node : node.getChild("URL");
      const href = url ? text.slice(url.from, url.to) : text.slice(node.from, node.to);
      el.dataset.href = href;
      el.textContent = href;
      parent.appendChild(el);
      return;
    }
    case "InlineMath": {
      const content = node.getChild("MathContent");
      const tex = content ? text.slice(content.from, content.to) : "";
      if (!cx.math) {
        appendText(parent, text.slice(node.from, node.to));
        return;
      }
      const el = document.createElement("span");
      el.className = "cm-lp-math cm-lp-math-inline";
      fillMath(el, tex, false, cx.onAsync);
      parent.appendChild(el);
      return;
    }
    case "FootnoteReference": {
      const el = document.createElement("sup");
      el.className = "cm-lp-footnote-ref";
      const label = node.getChild("FootnoteLabel");
      el.textContent = label ? text.slice(label.from, label.to) : "";
      parent.appendChild(el);
      return;
    }
    case "Escape":
      appendText(parent, text.slice(node.from + 1, node.to));
      return;
    default:
      renderInline(parent, node, text, node.from, node.to, cx);
  }
}
