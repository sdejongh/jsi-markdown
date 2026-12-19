/** Minimal CSS parser used by the theme tests (rules, nested at-rules, declarations). */
export interface CssRule {
  selectors: string[];
  declarations: Record<string, string>;
  /** Enclosing at-rule preludes, e.g. `["@media print"]`. */
  context: string[];
}

export function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

function splitTopLevel(text: string, separator: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote = "";
  let current = "";
  for (const ch of text) {
    if (quote) {
      if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    if (ch === separator && depth === 0 && !quote) {
      parts.push(current);
      current = "";
    } else current += ch;
  }
  parts.push(current);
  return parts.map((p) => p.trim()).filter(Boolean);
}

function parseDeclarations(body: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const decl of splitTopLevel(body, ";")) {
    const i = decl.indexOf(":");
    if (i > 0) out[decl.slice(0, i).trim()] = decl.slice(i + 1).trim();
  }
  return out;
}

export function parseCss(css: string): CssRule[] {
  const text = stripComments(css);
  const rules: CssRule[] = [];
  const walk = (src: string, context: string[]): void => {
    let i = 0;
    while (i < src.length) {
      const open = src.indexOf("{", i);
      const semi = src.indexOf(";", i);
      if (open < 0) break;
      if (semi >= 0 && semi < open && src.slice(i, semi).trim().startsWith("@")) {
        i = semi + 1; // statement at-rule such as @import
        continue;
      }
      const prelude = src.slice(i, open).trim();
      let depth = 1;
      let j = open + 1;
      while (j < src.length && depth > 0) {
        if (src[j] === "{") depth++;
        else if (src[j] === "}") depth--;
        j++;
      }
      const body = src.slice(open + 1, j - 1);
      if (prelude.startsWith("@")) {
        if (/^@(media|supports|layer)/.test(prelude)) walk(body, [...context, prelude]);
        else rules.push({ selectors: [prelude], declarations: {}, context });
      } else rules.push({ selectors: splitTopLevel(prelude, ","), declarations: parseDeclarations(body), context });
      i = j;
    }
  };
  walk(text, []);
  return rules;
}

/** Effective custom properties of a theme for a scheme (`.markdown-body` blocks, later wins). */
export function resolveVariables(css: string, scheme: "light" | "dark"): Record<string, string> {
  const vars: Record<string, string> = {};
  const wanted = scheme === "dark" ? [".markdown-body", '.markdown-body[data-scheme="dark"]'] : [".markdown-body"];
  for (const rule of parseCss(css)) {
    if (rule.context.length) continue;
    for (const sel of rule.selectors) {
      if (!wanted.includes(sel)) continue;
      for (const [k, v] of Object.entries(rule.declarations)) if (k.startsWith("--")) vars[k] = v;
    }
  }
  // Resolve var(--x) references between properties.
  for (let pass = 0; pass < 4; pass++) {
    for (const [k, v] of Object.entries(vars)) {
      vars[k] = v.replace(/var\((--[\w-]+)\)/g, (m, name: string) => vars[name] ?? m);
    }
  }
  return vars;
}

function channel(v: number): number {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex: string): number {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) throw new Error(`not a #rrggbb colour: ${hex}`);
  const n = parseInt(m[1], 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
