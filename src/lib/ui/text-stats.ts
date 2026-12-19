/**
 * Word and character counts for the status bar. A single pass over char
 * codes, no regex splitting or allocation, so it stays cheap on large files.
 */

export interface TextStats {
  words: number;
  characters: number;
}

function isSpace(code: number): boolean {
  return code === 32 || code === 10 || code === 9 || code === 13 || code === 12 || code === 11 || code === 160 || code === 0x3000;
}

/** Letters, digits and anything outside ASCII punctuation count as word content. */
function isWordChar(code: number): boolean {
  if (code >= 48 && code <= 57) return true; // 0-9
  if (code >= 65 && code <= 90) return true; // A-Z
  if (code >= 97 && code <= 122) return true; // a-z
  return code > 127 && !isSpace(code);
}

/** CJK ideographs, kana and hangul: every character counts as one word. */
function isCjk(code: number): boolean {
  return (
    (code >= 0x3040 && code <= 0x30ff) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0xac00 && code <= 0xd7af) ||
    (code >= 0xf900 && code <= 0xfaff)
  );
}

/**
 * Count words and characters. A word is a run of non-space characters that
 * contains at least one letter or digit, so Markdown markers (`#`, `-`, `>`,
 * `|`, `---`) are not counted.
 */
export function textStats(text: string): TextStats {
  let words = 0;
  let inToken = false;
  let tokenHasWord = false;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (isSpace(code)) {
      if (inToken && tokenHasWord) words++;
      inToken = false;
      tokenHasWord = false;
      continue;
    }
    if (isCjk(code)) {
      if (inToken && tokenHasWord) words++;
      words++;
      inToken = false;
      tokenHasWord = false;
      continue;
    }
    inToken = true;
    if (!tokenHasWord && isWordChar(code)) tokenHasWord = true;
  }
  if (inToken && tokenHasWord) words++;
  return { words, characters: text.length };
}

/** Compact number for the status bar: 1234 -> "1,234" (locale aware). */
export function formatCount(value: number, locale: string): string {
  return value.toLocaleString(locale);
}
