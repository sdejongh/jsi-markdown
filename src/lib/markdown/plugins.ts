/** In-house markdown-it plugins: front matter, heading ids/outline, task lists, TOC, source map, code fences. */
import type { MarkdownIt, StateBlock, StateCore, Token } from "markdown-it";
import type { OutlineItem } from "../core/types";
import { detectFrontMatter } from "./frontmatter";
import { escapeHtml, trust } from "./html";
import { sanitizeHtml } from "./sanitize";
import { highlightCode } from "./highlight";
import { renderTex, type MathOutput } from "./math";
import { Slugger, stripInline } from "./slug";

/** Per-render data shared between the rules, passed as the markdown-it `env`. */
export interface RenderEnv {
  /**
   * HTML produced by KaTeX, highlight.js and constants of this module. It is swapped in after sanitisation
   * (see `trust()`): sanitising the bulk of generated markup is the dominant cost of a render.
   */
  trusted: string[];
  trustNonce: string;
  outline: OutlineItem[];
  frontMatterYaml: string | null;
  /** First level-1 heading text. */
  firstH1: string | null;
  [key: string | symbol]: unknown;
}

function randomNonce(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function newEnv(): RenderEnv {
  return { trusted: [], trustNonce: randomNonce(), outline: [], frontMatterYaml: null, firstH1: null };
}

// --- Front matter -------------------------------------------------------------

export function frontMatterPlugin(md: MarkdownIt): void {
  md.block.ruler.before(
    "hr",
    "front_matter",
    (state: StateBlock, startLine: number, _endLine: number, silent: boolean) => {
      if (startLine !== 0 || state.src.charCodeAt(0) !== 0x2d) return false;
      const block = detectFrontMatter(state.src);
      if (!block) return false;
      if (silent) return true;
      const token = state.push("front_matter", "", 0);
      token.block = true;
      token.hidden = true;
      token.content = block.yaml;
      token.map = [0, block.endLine + 1];
      state.line = block.endLine + 1;
      return true;
    },
    { alt: [] },
  );
  md.renderer.rules.front_matter = () => "";
  md.core.ruler.push("front_matter_env", (state: StateCore) => {
    const env = state.env as unknown as RenderEnv;
    const first = state.tokens[0];
    if (first?.type === "front_matter") env.frontMatterYaml = first.content;
  });
}

// --- Headings, outline, TOC -----------------------------------------------------

export function headingsPlugin(md: MarkdownIt, options: { toc: boolean }): void {
  md.core.ruler.push("heading_ids", (state: StateCore) => {
    const env = state.env as unknown as RenderEnv;
    const slugger = new Slugger();
    const tokens = state.tokens;
    for (let i = 0; i < tokens.length - 1; i++) {
      const open = tokens[i];
      if (open.type !== "heading_open" || open.level !== 0) continue;
      const text = stripInline(tokens[i + 1].content);
      const id = slugger.unique(text);
      open.attrSet("id", id);
      const level = Number(open.tag.slice(1));
      env.outline.push({ level, text, line: open.map?.[0] ?? 0, id });
      if (level === 1 && env.firstH1 === null) env.firstH1 = text;
    }
  });

  if (!options.toc) return;
  md.core.ruler.push("toc", (state: StateCore) => {
    const tokens = state.tokens;
    for (let i = 0; i + 2 < tokens.length; i++) {
      if (tokens[i].type !== "paragraph_open" || tokens[i].level !== 0) continue;
      const inline = tokens[i + 1];
      if (inline.type !== "inline" || !/^\[\[?toc\]\]?$/i.test(inline.content.trim())) continue;
      const toc = new state.Token("toc", "nav", 0);
      toc.block = true;
      toc.map = tokens[i].map;
      tokens.splice(i, 3, toc);
    }
  });
  md.renderer.rules.toc = (tokens, idx, _opts, env) => {
    const token = tokens[idx];
    const line = token.attrGet("data-line");
    return renderToc((env as unknown as RenderEnv).outline, line === null ? null : Number(line));
  };
}

/** Nested `<ul>` of the outline. */
export function renderToc(outline: OutlineItem[], line: number | null): string {
  const attrs = line === null ? "" : ` data-line="${line}"`;
  if (outline.length === 0) return `<nav class="table-of-contents"${attrs}></nav>\n`;
  const base = Math.min(...outline.map((item) => item.level));
  let html = `<nav class="table-of-contents"${attrs}>`;
  let depth = 0; // number of open <ul>
  for (const item of outline) {
    const target = Math.min(item.level - base + 1, depth + 1);
    if (depth === 0) {
      html += "<ul>";
      depth = 1;
    } else if (target > depth) {
      html += "<ul>";
      depth++;
    } else {
      html += "</li>";
      while (depth > target) {
        html += "</ul></li>";
        depth--;
      }
    }
    html += `<li><a href="#${escapeHtml(item.id)}">${escapeHtml(item.text)}</a>`;
  }
  return `${html}</li>${"</ul></li>".repeat(depth - 1)}</ul></nav>\n`;
}

// --- Task lists -----------------------------------------------------------------

const TASK = /^\[([ xX])\][ \t]/;

export function taskListPlugin(md: MarkdownIt): void {
  md.core.ruler.after("inline", "task_lists", (state: StateCore) => {
    const tokens = state.tokens;
    for (let i = 2; i < tokens.length; i++) {
      const inline = tokens[i];
      if (inline.type !== "inline" || tokens[i - 1].type !== "paragraph_open" || tokens[i - 2].type !== "list_item_open") continue;
      const match = TASK.exec(inline.content);
      const first = inline.children?.[0];
      if (!match || !first || first.type !== "text" || !TASK.test(first.content)) continue;

      first.content = first.content.slice(4);
      inline.content = inline.content.slice(4);
      const checkbox = new state.Token("html_inline", "", 0);
      checkbox.content = `<input type="checkbox" class="task-list-item-checkbox"${match[1] === " " ? "" : " checked"}> `;
      inline.children!.unshift(checkbox);
      tokens[i - 2].attrJoin("class", "task-list-item");
      for (let j = i - 3; j >= 0; j--) {
        if (tokens[j].level === tokens[i - 2].level - 1 && /^(?:bullet|ordered)_list_open$/.test(tokens[j].type)) {
          if (!String(tokens[j].attrGet("class") ?? "").includes("contains-task-list")) tokens[j].attrJoin("class", "contains-task-list");
          break;
        }
      }
    }
  });
}

// --- Source map -----------------------------------------------------------------

/** Adds `data-line` to every block token that has a source map and is rendered by `renderToken`. */
export function sourceMapPlugin(md: MarkdownIt): void {
  md.core.ruler.push("source_map", (state: StateCore) => {
    for (const token of state.tokens) {
      if (token.map && token.block && token.nesting >= 0 && token.type !== "inline" && !token.hidden) {
        // Opening tokens, and self-contained blocks (hr, code_block, ...).
        if (token.nesting === 1 || token.type === "hr" || token.type === "code_block" || token.type === "toc") {
          token.attrSet("data-line", String(token.map[0]));
        }
      }
    }
  });
  // The fence rule and github-alerts render their own markup: they read `data-line` themselves.
}

// --- Code fences, mermaid, math fences -----------------------------------------------

export interface FenceOptions {
  mermaid: boolean;
  math: boolean;
  mathOutput: MathOutput;
  sourceMap: boolean;
}

/** First word of the info string, restricted to characters that can appear in a language name. */
export function fenceLanguage(info: string): string {
  const match = /^[\w+#.-]+/.exec(info.trim());
  return match ? match[0].toLowerCase() : "";
}

export function fencePlugin(md: MarkdownIt, options: FenceOptions): void {
  md.renderer.rules.fence = (tokens: Token[], idx: number, _opts: unknown, env: unknown) => {
    const token = tokens[idx];
    const lang = fenceLanguage(token.info);
    const line = options.sourceMap && token.map ? ` data-line="${token.map[0]}"` : "";
    const code = token.content;

    if (options.mermaid && lang === "mermaid") {
      return `<div class="mermaid-diagram"${line} data-source="${escapeHtml(code)}"><pre><code>${escapeHtml(code)}</code></pre></div>\n`;
    }
    if (options.math && lang === "math") {
      const tex = code.trim();
      return `<div class="math-block"${line} data-tex="${escapeHtml(tex)}">${trust(env, renderTex(tex, true, options.mathOutput))}</div>\n`;
    }
    const highlighted = lang ? highlightCode(code, lang) : null;
    const cls = lang ? `hljs language-${escapeHtml(lang)}` : "hljs";
    return `<pre${line}><code class="${cls}">${highlighted !== null ? trust(env, highlighted) : escapeHtml(code)}</code></pre>\n`;
  };
}

const iconCache = new Map<string, string>();
function safeIcon(icon: string): string {
  let html = iconCache.get(icon);
  if (html === undefined) iconCache.set(icon, (html = sanitizeHtml(icon)));
  return html;
}

/** Renders `github-alerts` tokens (replaces the plugin's own renderer): trusted icon, `data-line`. */
export function alertRender(md: MarkdownIt): void {
  md.renderer.rules.alert_open = (tokens, idx, _opts, env) => {
    const token = tokens[idx];
    const { title, type, icon } = token.meta as { title: string; type: string; icon: string };
    const line = token.attrGet("data-line");
    const lineAttr = line === null ? "" : ` data-line="${line}"`;
    return `<div class="markdown-alert markdown-alert-${escapeHtml(type)}"${lineAttr}><p class="markdown-alert-title">${icon ? trust(env, safeIcon(icon)) : ""}${escapeHtml(title)}</p>`;
  };
}
