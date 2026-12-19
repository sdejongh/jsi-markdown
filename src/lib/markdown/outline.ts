import type { OutlineItem } from "../core/types";
import { detectFrontMatter } from "./frontmatter";
import { Slugger, stripInline } from "./slug";

const ATX = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const SETEXT = /^ {0,3}(=+|-+)[ \t]*$/;
const BREAKS_PARAGRAPH = /^ {0,3}(?:>|[-*+][ \t]|\d{1,9}[.)][ \t]|(?:\*[ \t]*){3,}$|(?:_[ \t]*){3,}$)/;

/** Fast heading extraction straight from the source (ignores fenced code and front matter). */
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
    if (BREAKS_PARAGRAPH.test(line) || (paraStart < 0 && /^ {4,}/.test(line))) {
      endPara();
      continue;
    }
    if (paraStart < 0) paraStart = i;
    para.push(line.trim());
  }
  return out;
}
