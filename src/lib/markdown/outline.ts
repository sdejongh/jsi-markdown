import type { OutlineItem } from "../core/types";
import { detectFrontMatter } from "./frontmatter";
import { Slugger, stripInline } from "./slug";

const ATX = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const SETEXT = /^ {0,3}(=+|-+)[ \t]*$/;
const THEMATIC_BREAK = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:_[ \t]*){3,}|(?:-[ \t]*){3,})$/;
const LIST_ITEM = /^( {0,3})([-*+]|\d{1,9}[.)])([ \t]+)\S/;
const BLOCKQUOTE = /^ {0,3}>/;
const HTML_BLOCK_NAMES =
  "address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul";
/** CommonMark HTML block start conditions 1-6, each with its end condition (`null` = blank line). */
const HTML_STARTS: [RegExp, RegExp | null][] = [
  [/^ {0,3}<(?:script|pre|style|textarea)(?:\s|>|$)/i, /<\/(?:script|pre|style|textarea)>/i],
  [/^ {0,3}<!--/, /-->/],
  [/^ {0,3}<\?/, /\?>/],
  [/^ {0,3}<![A-Z]/, />/],
  [/^ {0,3}<!\[CDATA\[/, /\]\]>/],
  [new RegExp(`^ {0,3}</?(?:${HTML_BLOCK_NAMES})(?:\\s|/?>|$)`, "i"), null],
];

function indentOf(line: string): number {
  let n = 0;
  for (const ch of line) {
    if (ch === " ") n++;
    else if (ch === "\t") n += 4 - (n % 4);
    else break;
  }
  return n;
}

/**
 * Fast heading extraction straight from the source. Mirrors the renderer, which only
 * gives ids to top-level headings: fenced code, front matter, `$$` blocks, HTML blocks and
 * list item content are skipped. Same slugs as the renderer.
 */
export function extractOutline(source: string): OutlineItem[] {
  const out: OutlineItem[] = [];
  if (!source.includes("#") && !source.includes("=") && !source.includes("-")) return out;
  const lines = source.split(/\r\n|\r|\n/);
  const slugger = new Slugger();
  const fm = detectFrontMatter(source);
  let i = fm ? fm.endLine + 1 : 0;
  let fence: { char: string; len: number } | null = null;
  let paraStart = -1;
  const para: string[] = [];
  /** Content indentation of the list item we are in (null: not in a list). */
  let listIndent: number | null = null;

  const push = (level: number, raw: string, line: number) => {
    const text = stripInline(raw);
    out.push({ level, text, line, id: slugger.unique(text) });
  };
  const endPara = () => {
    paraStart = -1;
    para.length = 0;
  };

  for (; i < lines.length; i++) {
    const line = lines[i];
    if (fence) {
      const m = FENCE.exec(line);
      if (m && m[1][0] === fence.char && m[1].length >= fence.len && m[2].trim() === "") fence = null;
      continue;
    }
    if (line.trim() === "") {
      endPara();
      continue;
    }
    if (listIndent !== null) {
      if (indentOf(line) >= listIndent) {
        // Inside a list item: its content is not a top-level heading. Track fences opened there.
        const f = FENCE.exec(line.trimStart());
        if (indentOf(line) - listIndent < 4 && f && !(f[1][0] === "`" && f[2].includes("`"))) {
          fence = { char: f[1][0], len: f[1].length };
        }
        continue;
      }
      listIndent = null;
    }
    const f = FENCE.exec(line);
    if (f && !(f[1][0] === "`" && f[2].includes("`"))) {
      fence = { char: f[1][0], len: f[1].length };
      endPara();
      continue;
    }
    const atx = ATX.exec(line);
    if (atx) {
      push(atx[1].length, atx[2] ?? "", i);
      endPara();
      continue;
    }
    if (paraStart >= 0) {
      const s = SETEXT.exec(line);
      if (s) {
        push(s[1][0] === "=" ? 1 : 2, para.join("\n"), paraStart);
        endPara();
        continue;
      }
    }
    if (THEMATIC_BREAK.test(line) || BLOCKQUOTE.test(line)) {
      endPara();
      continue;
    }
    const item = LIST_ITEM.exec(line);
    if (item) {
      endPara();
      listIndent = item[1].length + item[2].length + Math.min(item[3].length, 4);
      continue;
    }
    // `$$` display math: skipped through its closing line (only when it is closed, like the renderer).
    if (/^ {0,3}\$\$/.test(line)) {
      const head = line.trim().slice(2).trimEnd();
      if (head.endsWith("$$") && head.length >= 2) {
        endPara();
        continue;
      }
      let close = -1;
      for (let j = i + 1; j < lines.length; j++) {
        if (lines[j].trimEnd().endsWith("$$")) {
          close = j;
          break;
        }
      }
      if (close >= 0) {
        endPara();
        i = close;
        continue;
      }
    }
    // HTML blocks (types 1-6): skipped through their end condition.
    const html = HTML_STARTS.find(([start]) => start.test(line));
    if (html) {
      endPara();
      const end = html[1];
      if (end === null) {
        while (i + 1 < lines.length && lines[i + 1].trim() !== "") i++;
      } else {
        let j = i;
        while (j < lines.length && !end.test(lines[j])) j++;
        i = Math.min(j, lines.length - 1);
      }
      continue;
    }
    if (paraStart < 0 && /^ {4,}/.test(line)) continue; // indented code
    if (paraStart < 0) paraStart = i;
    para.push(line.trim());
  }
  return out;
}
