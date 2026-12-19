import { cleanXmlText } from "./xml";

/** Layout helpers shared by the writers: bookmark names, table column widths, link targets. */

/**
 * Maps heading ids (slugs: any Unicode, any length) to bookmark names that
 * office applications accept: ASCII letters, digits and `_`, starting with a
 * letter, at most `maxLength` characters, unique.
 */
export class BookmarkNames {
  private readonly bySlug = new Map<string, string>();
  private readonly used = new Set<string>();

  constructor(private readonly maxLength = 40) {}

  /** The bookmark name for a slug (created on first use). */
  name(slug: string): string {
    const existing = this.bySlug.get(slug);
    if (existing) return existing;
    let base = slug
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^A-Za-z0-9_]+/g, "_")
      .replace(/^_+|_+$/g, "");
    if (!/^[A-Za-z]/.test(base)) base = `h_${base}`;
    base = base.slice(0, this.maxLength - 4).replace(/_+$/, "") || "h";
    let name = base;
    for (let i = 2; this.used.has(name.toLowerCase()); i++) name = `${base}_${i}`;
    this.used.add(name.toLowerCase());
    this.bySlug.set(slug, name);
    return name;
  }

  /** The bookmark name of a known slug, or null. */
  lookup(slug: string): string | null {
    return this.bySlug.get(slug) ?? null;
  }
}

/**
 * Column widths (same unit as `total`) from the text of each cell: columns get
 * a share proportional to their (dampened) content length, never below `min`.
 */
export function columnWidths(rows: string[][], columns: number, total: number, min: number): number[] {
  if (columns <= 0) return [];
  const weights: number[] = [];
  for (let c = 0; c < columns; c++) {
    let longest = 0;
    let word = 0;
    for (const row of rows) {
      const text = row[c] ?? "";
      longest = Math.max(longest, text.length);
      for (const w of text.split(/\s+/)) word = Math.max(word, w.length);
    }
    // Long prose wraps; short columns should not be squeezed below their longest word.
    weights.push(Math.max(3, Math.min(longest, 50), Math.min(word, 25) * 1.2));
  }
  // Every column gets the minimum, the rest is shared in proportion to the weights.
  const floor = Math.min(min, Math.floor(total / columns));
  const sum = weights.reduce((a, b) => a + b, 0);
  const spare = total - floor * columns;
  const widths = weights.map((w) => Math.floor(floor + (spare * w) / sum));
  widths[widths.length - 1] += total - widths.reduce((a, b) => a + b, 0);
  return widths;
}

/**
 * A safe link target, or null for schemes that must not be linked. Only what is
 * illegal in a URI is percent-encoded (spaces, non-ASCII, `<>"{}|\\^\``, and a `%`
 * that does not start an escape): existing escapes such as `%2F` are preserved.
 */
export function normalizeHref(href: string): string | null {
  const value = cleanXmlText(href).trim();
  if (!value || /^(?:javascript|vbscript|data):/i.test(value.replace(/[\s\u0000-\u001f]/g, ""))) return null;
  return value.replace(/%(?![0-9A-Fa-f]{2})|[^\x21-\x7E]|[<>"{}|\\^`]/gu, (c) => (c === "%" ? "%25" : encodeURIComponent(c)));
}

/**
 * Task list glyph: U+2610 / U+2612, the symbols Word itself uses for check boxes.
 * (U+2611 is avoided: many systems render it with a colour emoji font.)
 */
export function checkboxGlyph(checked: boolean): string {
  return checked ? "\u2612" : "\u2610";
}

/** Alt text of a rendered diagram (language neutral): `mermaid: <first line of the source>`. */
export function diagramAlt(source: string): string {
  const first = source.split("\n").find((line) => line.trim() !== "")?.trim() ?? "";
  return `mermaid: ${first}`.slice(0, 200).trim();
}

/** Text shown in place of an image that could not be loaded: `[alt]`, or `[file name]`. */
export function imageFallback(image: { alt: string; src: string }): string {
  if (image.alt.trim()) return `[${image.alt.trim()}]`;
  const name = image.src.startsWith("data:") ? "" : (image.src.split(/[?#]/)[0].split(/[/\\]/).filter(Boolean).pop() ?? "");
  return `[${name || "\u{1F5BC}"}]`;
}
