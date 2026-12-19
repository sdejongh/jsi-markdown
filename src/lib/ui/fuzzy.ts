/**
 * Small fuzzy matcher for the command palette and quick open.
 * Characters of the query must appear in order; contiguous runs, word starts
 * and early matches score higher.
 */

export interface FuzzyMatch {
  score: number;
  /** Indices of the matched characters in the target. */
  positions: number[];
}

function isWordStart(text: string, index: number): boolean {
  if (index === 0) return true;
  const previous = text[index - 1];
  const current = text[index];
  if (/[\s\-_./\\:()[\]]/.test(previous)) return true;
  // camelCase boundary
  return previous === previous.toLowerCase() && current !== current.toLowerCase();
}

/**
 * Match `query` against `text`. Returns null when not every query character
 * is found in order. Whitespace in the query is ignored.
 */
export function fuzzyMatch(query: string, text: string): FuzzyMatch | null {
  const needle = query.replace(/\s+/g, "").toLowerCase();
  if (!needle) return { score: 0, positions: [] };
  const haystack = text.toLowerCase();
  if (needle.length > haystack.length) return null;

  // Prefer an exact substring: best possible contiguous match.
  const substring = haystack.indexOf(needle);
  if (substring >= 0) {
    const positions = Array.from({ length: needle.length }, (_, i) => substring + i);
    let score = 100 + needle.length * 12 - substring * 0.5;
    if (isWordStart(text, substring)) score += 30;
    if (substring === 0) score += 20;
    if (needle.length === haystack.length) score += 40;
    return { score, positions };
  }

  // Greedy in-order scan, preferring word starts when available ahead.
  const positions: number[] = [];
  let score = 0;
  let from = 0;
  let previous = -2;
  for (const char of needle) {
    let index = haystack.indexOf(char, from);
    if (index < 0) return null;
    // Look ahead for a word-start occurrence of the same char (better match).
    if (index !== previous + 1) {
      let probe = index;
      while (probe >= 0) {
        if (isWordStart(text, probe)) {
          index = probe;
          break;
        }
        probe = haystack.indexOf(char, probe + 1);
      }
    }
    if (index === previous + 1) score += 15;
    else score -= Math.min(index - previous, 10);
    if (isWordStart(text, index)) score += 10;
    positions.push(index);
    previous = index;
    from = index + 1;
  }
  score -= positions[0] * 0.3;
  return { score, positions };
}

export interface Ranked<T> {
  item: T;
  match: FuzzyMatch;
}

/**
 * Filter and sort items by fuzzy score (stable for equal scores).
 * `boost` adds a per-item bonus (e.g. recently used commands).
 */
export function rankItems<T>(
  items: readonly T[],
  query: string,
  getText: (item: T) => string,
  boost: (item: T) => number = () => 0,
  limit = Infinity,
): Ranked<T>[] {
  const results: (Ranked<T> & { order: number; total: number })[] = [];
  items.forEach((item, order) => {
    const match = fuzzyMatch(query, getText(item));
    if (match) results.push({ item, match, order, total: match.score + boost(item) });
  });
  results.sort((a, b) => b.total - a.total || a.order - b.order);
  return results.slice(0, limit).map(({ item, match }) => ({ item, match }));
}

/** Split `text` into segments marking matched positions (for highlighting). */
export function highlightSegments(text: string, positions: readonly number[]): { text: string; match: boolean }[] {
  if (!positions.length) return [{ text, match: false }];
  const set = new Set(positions);
  const segments: { text: string; match: boolean }[] = [];
  for (let i = 0; i < text.length; i++) {
    const match = set.has(i);
    const last = segments[segments.length - 1];
    if (last && last.match === match) last.text += text[i];
    else segments.push({ text: text[i], match });
  }
  return segments;
}
