/**
 * Makes the live mode follow the render theme chosen for the preview.
 *
 * Render themes are CSS written for `.markdown-body` (real `<h1>`, `<a>`...). The
 * live mode draws CodeMirror lines and spans instead, styled with the application
 * tokens (`--editor-*`, `--syntax-*`, `--color-*`). `buildLiveThemeCss` turns the
 * theme CSS into a stylesheet for the editor host (`.jsi-live-theme`):
 *
 * 1. the theme variables (`--md-*`) of the root rules are copied to the host;
 * 2. the application tokens are redefined from those variables inside the host;
 * 3. simple element rules (`.markdown-body h2 { color }`) are mapped to the
 *    matching live classes, keeping only text-level declarations.
 *
 * Anything else (layout, widgets, print rules, at-rules) is dropped: the live
 * layout stays the editor's own.
 */

/** Class set on the editor host while the live theme applies. */
export const LIVE_THEME_CLASS = "jsi-live-theme";

const HOST = `.${LIVE_THEME_CLASS}`;

const ELEMENT_CLASSES: Record<string, string> = {
  h1: ".cm-line.cm-lp-h1",
  h2: ".cm-line.cm-lp-h2",
  h3: ".cm-line.cm-lp-h3",
  h4: ".cm-line.cm-lp-h4",
  h5: ".cm-line.cm-lp-h5",
  h6: ".cm-line.cm-lp-h6",
  strong: ".cm-lp-strong",
  b: ".cm-lp-strong",
  em: ".cm-lp-em",
  i: ".cm-lp-em",
  a: ".cm-lp-link",
  del: ".cm-lp-strike",
  s: ".cm-lp-strike",
  mark: ".cm-lp-highlight",
  blockquote: ".cm-line.cm-lp-quote",
};

const TEXT_PROPERTIES =
  /^(color|font-family|font-style|font-weight|font-variant(-[a-z]+)?|font-feature-settings|letter-spacing|text-transform|text-decoration(-[a-z]+)?|text-shadow)$/;

/** Application tokens redefined from the theme variables inside the host. */
const TOKEN_MAP: [string, string][] = [
  ["--editor-bg", "var(--md-bg)"],
  ["--editor-fg", "var(--md-fg)"],
  ["--editor-cursor", "var(--md-fg)"],
  ["--editor-selection", "var(--md-selection)"],
  ["--editor-gutter-fg", "var(--md-muted)"],
  ["--lp-font", "var(--md-font)"],
  ["--font-mono", "var(--md-font-mono)"],
  ["--color-bg", "var(--md-bg)"],
  ["--color-bg-subtle", "var(--md-subtle)"],
  ["--color-border", "var(--md-border)"],
  ["--color-border-strong", "var(--md-border-strong)"],
  ["--color-text-muted", "var(--md-muted)"],
  ["--color-text-faint", "var(--md-muted)"],
  ["--color-accent", "var(--md-accent)"],
  ["--color-accent-subtle", "color-mix(in srgb, var(--md-note) 14%, transparent)"],
  ["--color-success", "var(--md-tip)"],
  ["--color-success-subtle", "color-mix(in srgb, var(--md-tip) 14%, transparent)"],
  ["--color-warning", "var(--md-warning)"],
  ["--color-warning-subtle", "color-mix(in srgb, var(--md-warning) 16%, transparent)"],
  ["--color-danger", "var(--md-caution)"],
  ["--color-danger-subtle", "color-mix(in srgb, var(--md-caution) 14%, transparent)"],
  ["--syntax-heading", "var(--md-heading)"],
  ["--syntax-strong", "inherit"],
  ["--syntax-emphasis", "inherit"],
  ["--syntax-link", "var(--md-link)"],
  ["--syntax-url", "var(--md-link)"],
  ["--syntax-quote", "var(--md-quote-fg)"],
  ["--syntax-list-marker", "var(--md-accent)"],
  ["--syntax-code", "var(--md-inline-fg)"],
  ["--syntax-code-bg", "var(--md-code-bg)"],
  ["--syntax-comment", "var(--md-hl-comment)"],
  ["--syntax-keyword", "var(--md-hl-keyword)"],
  ["--syntax-string", "var(--md-hl-string)"],
  ["--syntax-number", "var(--md-hl-number)"],
  ["--syntax-constant", "var(--md-hl-symbol)"],
  ["--syntax-function", "var(--md-hl-title)"],
  ["--syntax-type", "var(--md-hl-type)"],
  ["--syntax-variable", "var(--md-hl-variable)"],
  ["--syntax-meta", "var(--md-hl-meta)"],
  ["--syntax-tag", "var(--md-hl-tag)"],
  ["--syntax-operator", "var(--md-fg)"],
];

interface Rule {
  selectors: string[];
  declarations: [property: string, value: string][];
}

/** Top-level style rules of a stylesheet; at-rules (media, font-face...) are skipped. */
function parseRules(css: string): Rule[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules: Rule[] = [];
  let index = 0;
  while (index < text.length) {
    const open = text.indexOf("{", index);
    if (open < 0) break;
    const prelude = text.slice(index, open).trim();
    let depth = 1;
    let close = open + 1;
    while (close < text.length && depth > 0) {
      const char = text[close];
      if (char === "{") depth++;
      else if (char === "}") depth--;
      close++;
    }
    const body = text.slice(open + 1, close - 1);
    index = close;
    if (!prelude || prelude.startsWith("@") || body.includes("{")) continue;
    rules.push({ selectors: prelude.split(",").map((s) => s.trim()), declarations: parseDeclarations(body) });
  }
  return rules;
}

function parseDeclarations(body: string): [string, string][] {
  const out: [string, string][] = [];
  // Split on `;` outside parentheses and quotes (data URIs, font stacks).
  let depth = 0;
  let quote = "";
  let start = 0;
  const push = (end: number) => {
    const part = body.slice(start, end);
    const colon = part.indexOf(":");
    if (colon > 0) {
      const property = part.slice(0, colon).trim();
      const value = part.slice(colon + 1).trim();
      if (property && value) out.push([property, value]);
    }
    start = end + 1;
  };
  for (let i = 0; i < body.length; i++) {
    const char = body[i];
    if (quote) {
      if (char === quote && body[i - 1] !== "\\") quote = "";
    } else if (char === '"' || char === "'") quote = char;
    else if (char === "(") depth++;
    else if (char === ")") depth = Math.max(0, depth - 1);
    else if (char === ";" && depth === 0) push(i);
  }
  push(body.length);
  return out;
}

/** Values that could load a resource or leave the declaration are refused. */
function safeValue(value: string): boolean {
  return !/url\s*\(|image-set|expression|@import|[{}<>\\]/i.test(value);
}

const ROOT = /^\.markdown-body(\[data-scheme="(?:light|dark)"\])?(.*)$/s;
const ELEMENT = /^\s+([a-z][a-z0-9]*)(:hover)?$/;

/**
 * Build the stylesheet that themes the live mode from render theme CSS
 * (base CSS, theme CSS and the user's custom CSS, in cascade order).
 */
export function buildLiveThemeCss(...sources: string[]): string {
  const variables: string[] = [];
  const elements: string[] = [];

  for (const rule of sources.flatMap(parseRules)) {
    for (const selector of rule.selectors) {
      const match = ROOT.exec(selector);
      if (!match) continue;
      const host = HOST + (match[1] ?? "");
      const rest = match[2];

      if (rest === "") {
        const kept = rule.declarations.filter(([p, v]) => (p.startsWith("--") || p === "color-scheme") && safeValue(v));
        if (kept.length) variables.push(`${host}{${kept.map(([p, v]) => `${p}:${v}`).join(";")}}`);
        continue;
      }

      const element = ELEMENT.exec(rest);
      const target = element && ELEMENT_CLASSES[element[1]];
      if (!element || !target) continue;
      const heading = /^h[1-6]$/.test(element[1]);
      const kept = rule.declarations.filter(
        ([p, v]) => (TEXT_PROPERTIES.test(p) || (heading && p === "border-bottom")) && safeValue(v),
      );
      if (!kept.length) continue;
      const scoped = `${host} .cm-lp-root ${target}${element[2] ?? ""}`;
      elements.push(`${scoped}{${kept.map(([p, v]) => `${p}:${v}`).join(";")}}`);
      // Syntax-highlighted spans inside the line carry their own colour: let the line colour win.
      if (heading && kept.some(([p]) => p === "color")) {
        elements.push(`${scoped} span:not(.cm-lp-link):not(.cm-lp-inline-code){color:inherit}`);
      }
    }
  }

  const tokens = `${HOST}{${TOKEN_MAP.map(([token, value]) => `${token}:${value}`).join(";")};color:var(--md-fg)}`;
  const typography = [
    `${HOST} .cm-lp-root .cm-line{line-height:var(--md-leading,1.65)}`,
    `${HOST} .cm-lp-root .cm-lp-inline-code{background-color:var(--md-inline-bg)}`,
  ];
  return [...variables, tokens, ...typography, ...elements].join("\n");
}
