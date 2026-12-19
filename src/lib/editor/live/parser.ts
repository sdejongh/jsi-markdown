/**
 * Lezer Markdown parser extensions for the syntax JSI Markdown supports beyond
 * CommonMark + GFM. They are used in every editor mode, so plain source
 * highlighting benefits from the `style` tags declared here too.
 *
 * Node names (stable, used by the live preview decorations):
 *   - `FrontMatter` (block, only at offset 0) > `FrontMatterMark`, `FrontMatterContent`
 *   - `BlockMath` (block) > `BlockMathMark`, `MathContent`
 *   - `InlineMath` > `InlineMathMark`, `MathContent`
 *   - `FootnoteReference` > `FootnoteMark`, `FootnoteLabel`
 *   - `FootnoteDefinition` (composite block) > `FootnoteDefinitionLabel`, child blocks
 *   - `CalloutMark` (`[!NOTE]` at the start of an inline section; only meaningful
 *     as the first thing inside a `Blockquote`)
 *   - `Highlight` > `HighlightMark` (`==text==`)
 */
import type {
  BlockContext,
  BlockParser,
  DelimiterType,
  Element,
  InlineContext,
  Line,
  MarkdownConfig,
  MarkdownExtension,
} from "@lezer/markdown";
import { tags as t } from "@lezer/highlight";
import type { Input } from "@lezer/common";

const enum Ch {
  Tab = 9,
  Newline = 10,
  Space = 32,
  Bang = 33,
  Dollar = 36,
  Digit0 = 48,
  Digit9 = 57,
  Colon = 58,
  Equals = 61,
  OpenBracket = 91,
  Backslash = 92,
  CloseBracket = 93,
  Caret = 94,
}

function isSpace(ch: number): boolean {
  return ch === Ch.Space || ch === Ch.Tab || ch === Ch.Newline || ch === 13 || ch < 0;
}

/* ------------------------------------------------------------------ */
/* Front matter                                                        */
/* ------------------------------------------------------------------ */

/** Maximum distance scanned for the closing `---` of a front matter block. */
const FRONT_MATTER_SCAN_LIMIT = 64 * 1024;

const frontMatterOpen = /^---[ \t]*$/;
const frontMatterClose = /^(?:---|\.\.\.)[ \t]*$/;

/** Find the end (exclusive, end of the closing line) of a front matter block starting at 0. */
function findFrontMatterEnd(input: Input, firstLineEnd: number): number {
  const limit = Math.min(input.length, FRONT_MATTER_SCAN_LIMIT);
  if (firstLineEnd >= limit) return -1;
  const text = input.read(firstLineEnd, limit);
  let pos = 0;
  while (pos < text.length) {
    // `pos` points at the newline that ends the previous line.
    const lineStart = pos + 1;
    let lineEnd = text.indexOf("\n", lineStart);
    if (lineEnd < 0) {
      // Last line of the scanned window: only accept it if it is the end of the input.
      if (limit < input.length) return -1;
      lineEnd = text.length;
    }
    if (frontMatterClose.test(text.slice(lineStart, lineEnd))) return firstLineEnd + lineEnd;
    pos = lineEnd;
  }
  return -1;
}

const FrontMatterParser: BlockParser = {
  name: "FrontMatter",
  before: "LinkReference",
  parse(cx: BlockContext, line: Line) {
    if (cx.lineStart !== 0 || cx.depth !== 1 || line.pos !== 0 || !frontMatterOpen.test(line.text)) return false;
    const input = (cx as unknown as { input?: Input }).input;
    if (!input) return false;
    const end = findFrontMatterEnd(input, line.text.length);
    if (end < 0) return false;
    const children: Element[] = [cx.elt("FrontMatterMark", 0, 3)];
    let contentFrom = -1;
    let contentTo = -1;
    while (cx.nextLine()) {
      const lineFrom = cx.lineStart;
      const lineTo = lineFrom + line.text.length;
      if (lineTo >= end) {
        if (contentFrom >= 0) children.push(cx.elt("FrontMatterContent", contentFrom, contentTo));
        children.push(cx.elt("FrontMatterMark", lineFrom, lineFrom + 3));
        cx.nextLine();
        break;
      }
      if (contentFrom < 0) contentFrom = lineFrom;
      contentTo = lineTo;
    }
    cx.addElement(cx.elt("FrontMatter", 0, end, children));
    return true;
  },
};

/* ------------------------------------------------------------------ */
/* Block math                                                          */
/* ------------------------------------------------------------------ */

function isBlockMathStart(line: Line): boolean {
  return line.next === Ch.Dollar && line.text.charCodeAt(line.pos + 1) === Ch.Dollar && line.indent - line.baseIndent < 4;
}

/** `line.depth` exists at runtime but is not part of the public typings. */
function lineDepth(line: Line): number {
  return (line as unknown as { depth: number }).depth;
}

const BlockMathParser: BlockParser = {
  name: "BlockMath",
  before: "FencedCode",
  parse(cx: BlockContext, line: Line) {
    if (!isBlockMathStart(line)) return false;
    const from = cx.lineStart + line.pos;
    const children: Element[] = [cx.elt("BlockMathMark", from, from + 2)];
    // Single-line form: `$$ x $$`.
    const rest = line.text.slice(line.pos + 2);
    const trimmed = rest.trimEnd();
    // `$$x$$ trailing text` is inline math inside a paragraph, not a block.
    const inner = rest.indexOf("$$");
    if (inner >= 0 && inner + 2 < trimmed.length) return false;
    if (trimmed.length >= 2 && trimmed.endsWith("$$")) {
      const closeFrom = cx.lineStart + line.pos + 2 + trimmed.length - 2;
      if (closeFrom > from + 2) children.push(cx.elt("MathContent", from + 2, closeFrom));
      children.push(cx.elt("BlockMathMark", closeFrom, closeFrom + 2));
      cx.nextLine();
      cx.addElement(cx.elt("BlockMath", from, closeFrom + 2, children));
      return true;
    }
    let contentFrom = trimmed.trim().length ? from + 2 : -1;
    let contentTo = contentFrom >= 0 ? cx.lineStart + line.text.length : -1;
    let end = cx.lineStart + line.text.length;
    const depth = cx.depth;
    while (cx.nextLine() && lineDepth(line) >= depth) {
      // An unterminated block stops at the first blank line instead of
      // swallowing the rest of the document while the user is typing.
      if (line.next < 0) break;
      const lineFrom = cx.lineStart + line.basePos;
      const text = line.text.slice(line.basePos);
      const t2 = text.trimEnd();
      for (const m of line.markers) children.push(m);
      end = cx.lineStart + line.text.length;
      if (t2.endsWith("$$")) {
        const closeFrom = lineFrom + t2.length - 2;
        if (closeFrom > lineFrom) {
          if (contentFrom < 0) contentFrom = lineFrom;
          contentTo = closeFrom;
        }
        if (contentFrom >= 0) children.splice(1, 0, cx.elt("MathContent", contentFrom, contentTo));
        children.push(cx.elt("BlockMathMark", closeFrom, closeFrom + 2));
        cx.nextLine();
        cx.addElement(cx.elt("BlockMath", from, closeFrom + 2, sortElements(children)));
        return true;
      }
      if (contentFrom < 0) contentFrom = lineFrom;
      contentTo = end;
    }
    // Unterminated (blank line or end of container): a single BlockMathMark.
    if (contentFrom >= 0) children.splice(1, 0, cx.elt("MathContent", contentFrom, contentTo));
    cx.addElement(cx.elt("BlockMath", from, end, sortElements(children)));
    return true;
  },
  endLeaf(_cx, line) {
    return isBlockMathStart(line);
  },
};

function sortElements(elts: Element[]): Element[] {
  return elts.sort((a, b) => a.from - b.from);
}

/* ------------------------------------------------------------------ */
/* Footnotes                                                           */
/* ------------------------------------------------------------------ */

const footnoteDefRe = /^\[\^([^\]\s]+)\]:/;

const FootnoteDefinitionParser: BlockParser = {
  name: "FootnoteDefinition",
  before: "LinkReference",
  parse(cx: BlockContext, line: Line) {
    if (line.next !== Ch.OpenBracket || line.indent - line.baseIndent >= 4) return false;
    const m = footnoteDefRe.exec(line.text.slice(line.pos));
    if (!m) return false;
    const labelFrom = cx.lineStart + line.pos;
    const labelTo = labelFrom + m[0].length;
    cx.startComposite("FootnoteDefinition", line.pos, 4);
    cx.addElement(cx.elt("FootnoteDefinitionLabel", labelFrom, labelTo));
    line.moveBase(line.skipSpace(line.pos + m[0].length));
    return null;
  },
};

function footnoteDefinitionComposite(_cx: BlockContext, line: Line, value: number): boolean {
  if (line.next < 0) return true; // blank line: may continue with indented content
  if (line.indent < line.baseIndent + value) return false;
  line.moveBaseColumn(line.baseIndent + value);
  return true;
}

const footnoteRefRe = /^\[\^([^\]\s^]+)\]/;

function parseFootnoteReference(cx: InlineContext, next: number, pos: number): number {
  if (next !== Ch.OpenBracket || cx.char(pos + 1) !== Ch.Caret) return -1;
  const m = footnoteRefRe.exec(cx.slice(pos, Math.min(cx.end, pos + 200)));
  if (!m) return -1;
  const end = pos + m[0].length;
  return cx.addElement(
    cx.elt("FootnoteReference", pos, end, [
      cx.elt("FootnoteMark", pos, pos + 2),
      cx.elt("FootnoteLabel", pos + 2, end - 1),
      cx.elt("FootnoteMark", end - 1, end),
    ]),
  );
}

/* ------------------------------------------------------------------ */
/* Inline math                                                         */
/* ------------------------------------------------------------------ */

function parseInlineMath(cx: InlineContext, next: number, pos: number): number {
  if (next !== Ch.Dollar) return -1;
  // `\$` is handled by the Escape parser before we get here only if it runs
  // first; we run before Escape, so check the preceding backslash ourselves.
  if (pos > cx.offset && cx.char(pos - 1) === Ch.Backslash) return -1;
  const double = cx.char(pos + 1) === Ch.Dollar;
  const markLen = double ? 2 : 1;
  const contentFrom = pos + markLen;
  if (contentFrom >= cx.end) return -1;
  const first = cx.char(contentFrom);
  if (!double && (isSpace(first) || first === Ch.Dollar)) return -1;
  for (let i = contentFrom; i < cx.end; i++) {
    const ch = cx.char(i);
    if (ch === Ch.Backslash) {
      i++;
      continue;
    }
    if (ch !== Ch.Dollar) continue;
    if (double) {
      if (cx.char(i + 1) !== Ch.Dollar) continue;
      if (i === contentFrom) return -1;
      const end = i + 2;
      return cx.addElement(
        cx.elt("InlineMath", pos, end, [
          cx.elt("InlineMathMark", pos, contentFrom),
          cx.elt("MathContent", contentFrom, i),
          cx.elt("InlineMathMark", i, end),
        ]),
      );
    }
    // Pandoc rules: no space before the closing `$`, no digit right after it.
    if (isSpace(cx.char(i - 1))) continue;
    const after = cx.char(i + 1);
    if (after >= Ch.Digit0 && after <= Ch.Digit9) continue;
    const end = i + 1;
    return cx.addElement(
      cx.elt("InlineMath", pos, end, [
        cx.elt("InlineMathMark", pos, contentFrom),
        cx.elt("MathContent", contentFrom, i),
        cx.elt("InlineMathMark", i, end),
      ]),
    );
  }
  return -1;
}

/* ------------------------------------------------------------------ */
/* Callout marker                                                      */
/* ------------------------------------------------------------------ */

const calloutRe = /^\[!([A-Za-z]+)\]([+-]?)(?=[ \t\r\n]|$)/;

function parseCalloutMark(cx: InlineContext, next: number, pos: number): number {
  if (next !== Ch.OpenBracket || cx.char(pos + 1) !== Ch.Bang || pos !== cx.offset) return -1;
  const m = calloutRe.exec(cx.slice(pos, Math.min(cx.end, pos + 40)));
  if (!m) return -1;
  return cx.addElement(cx.elt("CalloutMark", pos, pos + m[0].length));
}

/* ------------------------------------------------------------------ */
/* Highlight                                                           */
/* ------------------------------------------------------------------ */

const HighlightDelim: DelimiterType = { resolve: "Highlight", mark: "HighlightMark" };
const punctuation = /[!-/:-@[-`{-~\u00a1-\u00bf\u2010-\u2027\u2030-\u205e]/;

function parseHighlight(cx: InlineContext, next: number, pos: number): number {
  if (next !== Ch.Equals || cx.char(pos + 1) !== Ch.Equals || cx.char(pos + 2) === Ch.Equals) return -1;
  if (pos > cx.offset && cx.char(pos - 1) === Ch.Equals) return -1;
  const before = cx.slice(pos - 1, pos);
  const after = cx.slice(pos + 2, pos + 3);
  const sBefore = /\s|^$/.test(before);
  const sAfter = /\s|^$/.test(after);
  const pBefore = punctuation.test(before);
  const pAfter = punctuation.test(after);
  return cx.addDelimiter(
    HighlightDelim,
    pos,
    pos + 2,
    !sAfter && (!pAfter || sBefore || pBefore),
    !sBefore && (!pBefore || sAfter || pAfter),
  );
}

/* ------------------------------------------------------------------ */
/* Extension bundle                                                    */
/* ------------------------------------------------------------------ */

export const frontMatterExtension: MarkdownConfig = {
  defineNodes: [
    { name: "FrontMatter", block: true, style: { "FrontMatter/...": t.meta } },
    { name: "FrontMatterMark", style: t.processingInstruction },
    { name: "FrontMatterContent", style: t.meta },
  ],
  parseBlock: [FrontMatterParser],
};

export const mathExtension: MarkdownConfig = {
  defineNodes: [
    { name: "BlockMath", block: true },
    { name: "BlockMathMark", style: t.processingInstruction },
    { name: "InlineMath" },
    { name: "InlineMathMark", style: t.processingInstruction },
    { name: "MathContent", style: t.special(t.string) },
  ],
  parseBlock: [BlockMathParser],
  parseInline: [{ name: "InlineMath", parse: parseInlineMath, before: "Escape" }],
};

export const footnoteExtension: MarkdownConfig = {
  defineNodes: [
    { name: "FootnoteDefinition", block: true, composite: footnoteDefinitionComposite },
    { name: "FootnoteDefinitionLabel", style: t.labelName },
    { name: "FootnoteReference", style: t.labelName },
    { name: "FootnoteMark", style: t.processingInstruction },
    { name: "FootnoteLabel", style: t.labelName },
  ],
  parseBlock: [FootnoteDefinitionParser],
  parseInline: [{ name: "FootnoteReference", parse: parseFootnoteReference, before: "Link" }],
};

export const calloutExtension: MarkdownConfig = {
  defineNodes: [{ name: "CalloutMark", style: t.keyword }],
  parseInline: [{ name: "CalloutMark", parse: parseCalloutMark, before: "Link" }],
};

export const highlightExtension: MarkdownConfig = {
  defineNodes: [
    { name: "Highlight", style: { "Highlight/...": t.special(t.content) } },
    { name: "HighlightMark", style: t.processingInstruction },
  ],
  parseInline: [{ name: "Highlight", parse: parseHighlight, after: "Emphasis" }],
};

export const parserExtensions: MarkdownExtension = [
  frontMatterExtension,
  mathExtension,
  footnoteExtension,
  calloutExtension,
  highlightExtension,
];
