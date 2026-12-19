/**
 * Markdown rendering pipeline (markdown-it). CONTRACT - keep these exports.
 *
 * DOM vocabulary of the rendered output (shared with `$lib/themes` and
 * `$lib/export`): the output is meant to be placed inside an element with
 * class `markdown-body`.
 *   - block elements carry `data-line="<0-based source line>"` when `sourceMap` is on
 *   - headings have an `id` (slug); `.table-of-contents` for `[TOC]` / `[[toc]]`
 *   - code blocks: `<pre><code class="hljs language-xxx">` with highlight.js token classes
 *   - task lists: `ul.contains-task-list > li.task-list-item > input[type=checkbox]`
 *   - callouts: `div.markdown-alert.markdown-alert-{note|tip|important|warning|caution}`
 *     with a `p.markdown-alert-title`
 *   - footnotes: `sup.footnote-ref`, `section.footnotes`
 *   - math: KaTeX output inside `span.math-inline` / `div.math-block`
 *     (the TeX source is kept in a `data-tex` attribute)
 *   - mermaid: `div.mermaid-diagram` containing the rendered `<svg>`
 *     (the source is kept in a `data-source` attribute)
 * The HTML is always sanitised (no scripts, no event handlers).
 */
import { settings } from "../core/settings.svelte";
import type { OutlineItem } from "../core/types";
import { extractOutline as extractOutlineImpl } from "./outline";

export { default as Preview } from "./Preview.svelte";

export interface RenderOptions {
  math: boolean;
  mermaid: boolean;
  emoji: boolean;
  footnotes: boolean;
  callouts: boolean;
  toc: boolean;
  breaks: boolean;
  linkify: boolean;
  typographer: boolean;
  /** Add `data-line` attributes for scroll sync. Default false. */
  sourceMap: boolean;
  /** KaTeX output. `mathml` needs no CSS/fonts (used by some exports). Default "htmlAndMathml". */
  mathOutput: "html" | "mathml" | "htmlAndMathml";
  /** Map an image/link URL found in the document to the URL to emit (e.g. resolve relative paths). */
  resolveUrl: ((url: string, kind: "image" | "link") => string) | null;
}

export interface RenderResult {
  /** Sanitised HTML. Mermaid blocks are still placeholders: see `enhance()`. */
  html: string;
  /** Parsed YAML front matter, or null. */
  frontMatter: Record<string, unknown> | null;
  outline: OutlineItem[];
  /** Front matter `title`, else the first level-1 heading, else null. */
  title: string | null;
}

/** Options derived from the user settings (`settings.value.markdown`). */
export function optionsFromSettings(): RenderOptions {
  const m = settings.value.markdown;
  return {
    math: m.math,
    mermaid: m.mermaid,
    emoji: m.emoji,
    footnotes: m.footnotes,
    callouts: m.callouts,
    toc: m.toc,
    breaks: m.breaks,
    linkify: m.linkify,
    typographer: m.typographer,
    sourceMap: false,
    mathOutput: "htmlAndMathml",
    resolveUrl: null,
  };
}

/** Render Markdown to sanitised HTML. Lazily loads what the options need (KaTeX...). */
export async function renderMarkdown(source: string, options?: Partial<RenderOptions>): Promise<RenderResult> {
  // markdown-it and its plugins live in their own chunk: they are not part of the main bundle.
  const { render } = await import("./render");
  return render(source, { ...optionsFromSettings(), ...options });
}

/**
 * Asynchronous post-processing of rendered HTML already attached to the DOM:
 * renders Mermaid diagrams (lazy-loaded). Safe to call repeatedly on the same
 * element (already processed nodes are skipped).
 */
export async function enhance(root: HTMLElement, options?: { theme?: "light" | "dark" }): Promise<void> {
  if (!root.querySelector(".mermaid-diagram[data-source]")) return;
  const { enhanceMermaid } = await import("./mermaid");
  await enhanceMermaid(root, options?.theme ?? "light");
}

/**
 * Render a complete document into a detached-from-layout but measurable
 * element (needed by exporters): Markdown -> HTML -> `enhance()`.
 * Call `dispose()` when done.
 */
export async function renderDocument(
  source: string,
  options?: Partial<RenderOptions> & { theme?: "light" | "dark" },
): Promise<RenderResult & { element: HTMLElement; dispose: () => void }> {
  const { theme = "light", ...renderOptions } = options ?? {};
  const result = await renderMarkdown(source, renderOptions);
  const element = document.createElement("div");
  element.className = "markdown-body";
  element.dataset.scheme = theme;
  element.style.cssText = "position:fixed;left:-100000px;top:0;width:800px;visibility:hidden;pointer-events:none";
  element.innerHTML = result.html;
  document.body.appendChild(element);
  try {
    await enhance(element, { theme });
  } catch (error) {
    element.remove();
    throw error;
  }
  return { ...result, element, dispose: () => element.remove() };
}

/** Fast heading extraction straight from the source (ignores fenced code). */
export function extractOutline(source: string): OutlineItem[] {
  return extractOutlineImpl(source);
}

/**
 * CSS required by the rendered output independently of the render theme:
 * KaTeX layout, structural rules. `fontBaseUrl` rewrites KaTeX font URLs
 * (pass null to drop @font-face rules, e.g. for MathML-only exports).
 */
export async function getBaseCss(options?: { fontBaseUrl?: string | null }): Promise<string> {
  const { buildBaseCss } = await import("./css");
  return buildBaseCss(options);
}
