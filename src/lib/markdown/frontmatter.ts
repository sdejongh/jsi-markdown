/** Front matter detection shared by the parser and the outline extractor. */

export interface FrontMatterBlock {
  /** Line index of the closing delimiter (0-based). */
  endLine: number;
  /** Raw YAML between the delimiters. */
  yaml: string;
}

/**
 * Detect a YAML front matter block at the very start of `src` (`---` ... `---`
 * or `...`). The content must look like YAML (a `key:` line or a comment first),
 * so that a document starting with a thematic break is not swallowed.
 */
export function detectFrontMatter(src: string): FrontMatterBlock | null {
  if (!src.startsWith("---")) return null;
  const lines = src.split(/\r\n|\r|\n/);
  if (!/^---[ \t]*$/.test(lines[0])) return null;
  for (let i = 1; i < lines.length; i++) {
    if (/^(?:---|\.\.\.)[ \t]*$/.test(lines[i])) {
      const body = lines.slice(1, i);
      const first = body.find((l) => l.trim() !== "");
      if (first !== undefined && !/^(?:#|[\w"'.-][^:]*:(?:\s|$)|- )/.test(first)) return null;
      if (first === undefined && i > 1) return null;
      return { endLine: i, yaml: body.join("\n") };
    }
  }
  return null;
}
