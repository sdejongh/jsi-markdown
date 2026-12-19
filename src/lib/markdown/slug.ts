/**
 * Heading text normalisation and slugs. Shared by the renderer and the fast
 * `extractOutline()` so that both produce exactly the same ids.
 */

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** Reduce the raw Markdown of a heading to its visible plain text. */
export function stripInline(raw: string): string {
  let s = raw;
  s = s.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1"); // images
  s = s.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1"); // inline links
  s = s.replace(/\[([^\]]*)\]\[[^\]]*\]/g, "$1"); // reference links
  s = s.replace(/<(?:https?:\/\/|mailto:)[^>]*>/gi, ""); // autolinks
  s = s.replace(/<\/?[A-Za-z][^>]*>/g, ""); // inline html
  s = s.replace(/`+([^`]*)`+/g, "$1"); // code spans
  s = s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, body: string) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      try {
        return String.fromCodePoint(code);
      } catch {
        return whole;
      }
    }
    return ENTITIES[body.toLowerCase()] ?? whole;
  });
  s = s.replace(/\\([!-/:-@[-`{-~])/g, "$1"); // backslash escapes
  s = s.replace(/[*~]+/g, ""); // emphasis, strikethrough
  s = s.replace(/(^|[^\w])_+|_+(?=$|[^\w])/g, "$1"); // intraword underscores are kept
  return s.replace(/\s+/g, " ").trim();
}

/** GitHub-like slug of a plain text. */
export function slugify(text: string): string {
  const slug = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, "")
    .trim()
    .replace(/\s/g, "-");
  return slug || "section";
}

/** Hands out unique slugs: `foo`, `foo-1`, `foo-2`... */
export class Slugger {
  #used = new Set<string>();
  #counts = new Map<string, number>();

  unique(text: string): string {
    const base = slugify(text);
    let slug = base;
    let n = this.#counts.get(base) ?? 0;
    while (this.#used.has(slug)) slug = `${base}-${++n}`;
    this.#counts.set(base, n);
    this.#used.add(slug);
    return slug;
  }
}
