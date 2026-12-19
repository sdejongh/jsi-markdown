/**
 * Math: in-house markdown-it rules for `$...$`, `$$...$$` and ```` ```math ```` fences,
 * rendered with KaTeX, which is imported dynamically only for documents that contain math.
 */
import type { MarkdownIt, StateBlock, StateInline } from "markdown-it";
import { escapeHtml, trust } from "./html";
import { sanitizeHtml } from "./sanitize";

type KaTeX = typeof import("katex").default;
export type MathOutput = "html" | "mathml" | "htmlAndMathml";

let katex: KaTeX | null = null;
let loading: Promise<void> | null = null;

/** Cheap pre-check: can this source contain math? */
export function mayContainMath(source: string): boolean {
  return source.includes("$") || source.includes("```math") || source.includes("~~~math");
}

export async function loadKatex(): Promise<void> {
  if (katex) return;
  loading ??= import("katex")
    .then((m) => {
      katex = m.default;
    })
    .catch(() => {
      loading = null;
    });
  await loading;
}

const cache = new Map<string, string>();

/** Render TeX to an HTML string. Never throws. */
export function renderTex(tex: string, displayMode: boolean, output: MathOutput): string {
  if (!katex) return `<code class="math-error">${escapeHtml(tex)}</code>`; // (not cached: KaTeX may load later)
  const key = `${displayMode ? "d" : "i"}${output}\u0000${tex}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  let html: string;
  try {
    html = katex.renderToString(tex, {
      displayMode,
      output,
      throwOnError: false,
      strict: "ignore",
      trust: false,
      errorColor: "#cc0000",
    });
  } catch (error) {
    html = `<span class="math-error" title="${escapeHtml(String(error))}">${escapeHtml(tex)}</span>`;
  }
  // Every fragment is sanitised exactly once, when it enters the cache.
  html = sanitizeHtml(html);
  if (cache.size > 500) cache.delete(cache.keys().next().value as string);
  cache.set(key, html);
  return html;
}

function isEscaped(src: string, index: number): boolean {
  let backslashes = 0;
  for (let i = index - 1; i >= 0 && src.charCodeAt(i) === 0x5c; i--) backslashes++;
  return backslashes % 2 === 1;
}

const isSpace = (code: number) => code === 0x20 || code === 0x09 || code === 0x0a;
const isDigit = (code: number) => code >= 0x30 && code <= 0x39;

function mathInline(state: StateInline, silent: boolean): boolean {
  const src = state.src;
  const start = state.pos;
  if (src.charCodeAt(start) !== 0x24) return false;
  const display = src.charCodeAt(start + 1) === 0x24;
  const open = display ? 2 : 1;
  const contentStart = start + open;
  if (contentStart >= state.posMax) return false;
  // `$ x$`: an opening dollar is never followed by a space.
  if (!display && isSpace(src.charCodeAt(contentStart))) return false;

  let end = contentStart;
  for (;;) {
    end = src.indexOf("$", end);
    if (end < 0 || end >= state.posMax) return false;
    if (isEscaped(src, end)) {
      end++;
      continue;
    }
    if (display) {
      if (src.charCodeAt(end + 1) === 0x24 && end > contentStart) break;
      end++;
      continue;
    }
    // Single dollar: the closing one follows a non-space and is not followed by a digit ("$5 and $10").
    if (end > contentStart && !isSpace(src.charCodeAt(end - 1)) && !isDigit(src.charCodeAt(end + 1))) break;
    end++;
  }
  const content = src.slice(contentStart, end);
  if (content.trim() === "") return false;
  if (!silent) {
    const token = state.push("math_inline", "span", 0);
    token.content = content;
    token.markup = display ? "$$" : "$";
    token.meta = { display };
  }
  state.pos = end + open;
  return true;
}

function mathBlock(state: StateBlock, startLine: number, endLine: number, silent: boolean): boolean {
  if (state.sCount[startLine] - state.blkIndent >= 4) return false;
  const src = state.src;
  const first = state.bMarks[startLine] + state.tShift[startLine];
  const firstMax = state.eMarks[startLine];
  if (src.charCodeAt(first) !== 0x24 || src.charCodeAt(first + 1) !== 0x24) return false;

  const head = src.slice(first + 2, firstMax);
  const parts: string[] = [];
  let nextLine = startLine + 1;
  const trimmedHead = head.trimEnd();
  if (trimmedHead.length >= 2 && trimmedHead.endsWith("$$") && !isEscaped(src, first + 2 + trimmedHead.length - 2)) {
    parts.push(trimmedHead.slice(0, -2));
  } else {
    parts.push(head);
    let closed = false;
    for (; nextLine < endLine; nextLine++) {
      const from = state.bMarks[nextLine] + state.tShift[nextLine];
      const text = src.slice(from, state.eMarks[nextLine]);
      const trimmed = text.trimEnd();
      if (trimmed.endsWith("$$") && !isEscaped(src, from + trimmed.length - 2)) {
        parts.push(trimmed.slice(0, -2));
        nextLine++;
        closed = true;
        break;
      }
      parts.push(text);
    }
    if (!closed) return false; // never swallow the rest of the document while the user is typing
  }
  if (silent) return true;
  const token = state.push("math_block", "div", 0);
  token.block = true;
  token.content = parts.join("\n").trim();
  token.markup = "$$";
  token.map = [startLine, nextLine];
  state.line = nextLine;
  return true;
}

function dataLine(token: { map: [number, number] | null }, sourceMap: boolean): string {
  return sourceMap && token.map ? ` data-line="${token.map[0]}"` : "";
}

export interface MathPluginOptions {
  output: MathOutput;
  sourceMap: boolean;
}

export function mathPlugin(md: MarkdownIt, options: MathPluginOptions): void {
  md.inline.ruler.before("escape", "math_inline", mathInline);
  md.block.ruler.before("fence", "math_block", mathBlock, { alt: ["paragraph", "reference", "blockquote", "list"] });
  md.renderer.rules.math_inline = (tokens, idx, _opts, env) => {
    const token = tokens[idx];
    const html = renderTex(token.content, token.meta?.display === true, options.output);
    return `<span class="math-inline" data-tex="${escapeHtml(token.content)}">${trust(env, html)}</span>`;
  };
  md.renderer.rules.math_block = (tokens, idx, _opts, env) => {
    const token = tokens[idx];
    const html = renderTex(token.content, true, options.output);
    return `<div class="math-block"${dataLine(token, options.sourceMap)} data-tex="${escapeHtml(token.content)}">${trust(env, html)}</div>\n`;
  };
}
