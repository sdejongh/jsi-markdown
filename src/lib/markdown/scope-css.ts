/**
 * Scope user CSS to the preview so it cannot restyle the application chrome.
 * A small tolerant CSS walker: it prefixes style-rule selectors, recurses into
 * `@media`/`@supports`/`@layer`, keeps `@font-face`/`@keyframes` as they are and drops
 * `@import`, `@namespace` and `@charset` (nothing is ever fetched).
 */

const BLOCK_AT_RULES = new Set(["media", "supports", "layer", "container", "scope"]);
const PASS_THROUGH_AT_RULES = new Set(["font-face", "keyframes", "-webkit-keyframes", "counter-style", "property", "page"]);

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

/** Index of the `}` matching the `{` at `open`, ignoring strings. */
function matchingBrace(css: string, open: number): number {
  let depth = 0;
  let quote = "";
  for (let i = open; i < css.length; i++) {
    const ch = css[i];
    if (quote) {
      if (ch === "\\") i++;
      else if (ch === quote) quote = "";
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) return i;
  }
  return css.length - 1;
}

function splitSelectors(list: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < list.length; i++) {
    const ch = list[i];
    if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    else if (ch === "," && depth === 0) {
      out.push(list.slice(start, i));
      start = i + 1;
    }
  }
  out.push(list.slice(start));
  return out;
}

function scopeSelector(selector: string, scope: string): string {
  const s = selector.trim();
  if (!s) return "";
  // `html`, `body` and `:root` mean "the page", i.e. the preview itself.
  const root = /^(?:html|body|:root)(?![\w-])/.exec(s);
  if (root) return `${scope}${s.slice(root[0].length)}`;
  return `${scope} ${s}`;
}

function sanitizeDeclarations(body: string): string {
  // Nothing may escape the pane or load remote resources.
  return body
    .replace(/position\s*:\s*fixed/gi, "position:absolute")
    .replace(/@import[^;]*;?/gi, "")
    .replace(/url\(\s*(['"]?)\s*(?!data:|#)[^)]*\)/gi, "none");
}

export function scopeCss(input: string, scope: string): string {
  const css = stripComments(input);
  let out = "";
  let i = 0;
  while (i < css.length) {
    const open = css.indexOf("{", i);
    const semi = css.indexOf(";", i);
    if (open < 0 && semi < 0) break;
    // Statement at-rules without a block (`@import ...;`, `@charset ...;`).
    if (semi >= 0 && (open < 0 || semi < open)) {
      i = semi + 1;
      continue;
    }
    const prelude = css.slice(i, open).trim();
    const close = matchingBrace(css, open);
    const body = css.slice(open + 1, close);
    i = close + 1;
    if (prelude.startsWith("@")) {
      const name = /^@([\w-]+)/.exec(prelude)?.[1]?.toLowerCase() ?? "";
      if (BLOCK_AT_RULES.has(name)) out += `${prelude}{${scopeCss(body, scope)}}\n`;
      else if (PASS_THROUGH_AT_RULES.has(name)) out += `${prelude}{${sanitizeDeclarations(body)}}\n`;
      continue;
    }
    const selectors = splitSelectors(prelude).map((sel) => scopeSelector(sel, scope)).filter(Boolean);
    if (selectors.length) out += `${selectors.join(",")}{${sanitizeDeclarations(body)}}\n`;
  }
  return out;
}
