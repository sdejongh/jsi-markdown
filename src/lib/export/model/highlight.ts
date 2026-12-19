/** Compact light syntax palette (GitHub light) keyed by highlight.js token classes. */
import type { Marks } from "./types";

const PALETTE: Record<string, Marks> = {
  keyword: { color: "D73A49" },
  doctag: { color: "D73A49" },
  "template-tag": { color: "D73A49" },
  "template-variable": { color: "D73A49" },
  type: { color: "D73A49" },
  title: { color: "6F42C1" },
  attr: { color: "005CC5" },
  attribute: { color: "005CC5" },
  literal: { color: "005CC5" },
  meta: { color: "005CC5" },
  number: { color: "005CC5" },
  operator: { color: "005CC5" },
  variable: { color: "005CC5" },
  property: { color: "005CC5" },
  params: { color: "24292E" },
  "selector-attr": { color: "005CC5" },
  "selector-class": { color: "005CC5" },
  "selector-id": { color: "005CC5" },
  regexp: { color: "032F62" },
  string: { color: "032F62" },
  "built_in": { color: "E36209" },
  symbol: { color: "E36209" },
  comment: { color: "6A737D", italic: true },
  code: { color: "6A737D" },
  formula: { color: "6A737D" },
  name: { color: "22863A" },
  quote: { color: "22863A" },
  "selector-tag": { color: "22863A" },
  "selector-pseudo": { color: "22863A" },
  subst: { color: "24292E" },
  section: { color: "005CC5", bold: true },
  bullet: { color: "735C0F" },
  emphasis: { italic: true },
  strong: { bold: true },
  addition: { color: "22863A" },
  deletion: { color: "B31D28" },
};

/** Marks for an element's class list (`hljs-keyword`, `hljs-title function_`...), or null. */
export function tokenMarks(className: string): Marks | null {
  for (const cls of className.split(/\s+/)) {
    if (cls.startsWith("hljs-")) {
      const marks = PALETTE[cls.slice(5)];
      if (marks) return marks;
    }
  }
  return null;
}
