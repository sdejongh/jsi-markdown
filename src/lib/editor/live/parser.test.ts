import { describe, expect, it } from "vitest";
import { markdownLanguage } from "@codemirror/lang-markdown";
import type { MarkdownParser } from "@lezer/markdown";
import { markdownParserExtensions } from "./index";

const parser = (markdownLanguage.parser as MarkdownParser).configure(markdownParserExtensions);

/** `Name[from,to]` for every node, in document order. */
function nodes(doc: string): string[] {
  const out: string[] = [];
  parser.parse(doc).iterate({
    enter(n) {
      out.push(`${n.name}[${n.from},${n.to}]`);
    },
  });
  return out;
}

function names(doc: string): string[] {
  return nodes(doc).map((n) => n.slice(0, n.indexOf("[")));
}

function find(doc: string, name: string): string[] {
  return nodes(doc).filter((n) => n.startsWith(name + "["));
}

describe("front matter", () => {
  it("parses a closed block at the start of the document", () => {
    const doc = "---\ntitle: x\n---\n# H";
    expect(find(doc, "FrontMatter")).toEqual(["FrontMatter[0,16]"]);
    expect(find(doc, "FrontMatterContent")).toEqual(["FrontMatterContent[4,12]"]);
    expect(find(doc, "FrontMatterMark")).toEqual(["FrontMatterMark[0,3]", "FrontMatterMark[13,16]"]);
    expect(names(doc)).toContain("ATXHeading1");
  });

  it("accepts `...` as closing line", () => {
    expect(find("---\na: 1\n...\ntext", "FrontMatter")).toEqual(["FrontMatter[0,12]"]);
  });

  it("is a horizontal rule when unclosed", () => {
    const doc = "---\nno close\n";
    expect(names(doc)).not.toContain("FrontMatter");
    expect(names(doc)).toContain("HorizontalRule");
  });

  it("only exists at offset 0", () => {
    const doc = "text\n\n---\na: 1\n---\n";
    expect(names(doc)).not.toContain("FrontMatter");
  });
});

describe("math", () => {
  it("parses inline math and keeps its content opaque", () => {
    const doc = "a $a*b*c$ and $\\alpha$";
    expect(find(doc, "InlineMath")).toEqual(["InlineMath[2,9]", "InlineMath[14,22]"]);
    expect(names(doc)).not.toContain("Emphasis");
    expect(names(doc)).not.toContain("Escape");
  });

  it("follows the Pandoc rules for dollars", () => {
    expect(names("costs $5 and $10 today")).not.toContain("InlineMath");
    expect(names("a $ b $ c")).not.toContain("InlineMath");
    expect(names("x $a$5")).not.toContain("InlineMath");
  });

  it("keeps escaped dollars as escapes", () => {
    const doc = "price \\$5 and \\$6";
    expect(names(doc)).not.toContain("InlineMath");
    expect(find(doc, "Escape").length).toBe(2);
  });

  it("parses inline display math", () => {
    expect(find("a $$x$$ b", "InlineMath")).toEqual(["InlineMath[2,7]"]);
    expect(find("a $$x$$ b", "InlineMathMark")).toEqual(["InlineMathMark[2,4]", "InlineMathMark[5,7]"]);
  });

  it("parses multi-line block math", () => {
    const doc = "$$\na\nb\n$$\nafter";
    expect(find(doc, "BlockMath")).toEqual(["BlockMath[0,9]"]);
    expect(find(doc, "MathContent")).toEqual(["MathContent[3,6]"]);
    expect(names(doc)).toContain("Paragraph");
  });

  it("parses single-line block math", () => {
    expect(find("$$ e=mc^2 $$\n", "BlockMath")).toEqual(["BlockMath[0,12]"]);
    expect(find("$$ e=mc^2 $$\n", "MathContent")).toEqual(["MathContent[2,10]"]);
  });

  it("does not run past its container", () => {
    const doc = "> $$\n> x\n\nout";
    expect(find(doc, "BlockMath")).toEqual(["BlockMath[2,8]"]);
    expect(find(doc, "Paragraph")).toEqual(["Paragraph[10,13]"]);
    const list = "- $$\n  x\n  $$\n- b";
    expect(find(list, "BlockMath")).toEqual(["BlockMath[2,13]"]);
    expect(find(list, "ListItem").length).toBe(2);
  });

  it("does not run away", () => {
    const trailing = "$$x$$ tail\n\npara";
    expect(names(trailing)).not.toContain("BlockMath");
    expect(find(trailing, "InlineMath")).toEqual(["InlineMath[0,5]"]);
    const open = "$$\nopen\n\n# H";
    expect(find(open, "BlockMath")).toEqual(["BlockMath[0,7]"]);
    expect(find(open, "BlockMathMark").length).toBe(1);
    expect(names(open)).toContain("ATXHeading1");
  });

  it("interrupts a paragraph", () => {
    expect(names("text\n$$\nx\n$$")).toContain("BlockMath");
  });
});

describe("footnotes", () => {
  it("parses references next to each other and keeps superscript", () => {
    const doc = "x[^1] and [^a][^b] x^2^";
    expect(find(doc, "FootnoteReference")).toEqual([
      "FootnoteReference[1,5]",
      "FootnoteReference[10,14]",
      "FootnoteReference[14,18]",
    ]);
    expect(find(doc, "FootnoteLabel")).toEqual(["FootnoteLabel[3,4]", "FootnoteLabel[12,13]", "FootnoteLabel[16,17]"]);
    expect(names(doc)).toContain("Superscript");
  });

  it("parses definitions with indented continuation", () => {
    const doc = "[^1]: note\n    more\n\nafter";
    expect(find(doc, "FootnoteDefinition")).toEqual(["FootnoteDefinition[0,19]"]);
    expect(find(doc, "FootnoteDefinitionLabel")).toEqual(["FootnoteDefinitionLabel[0,5]"]);
    expect(names(doc)).not.toContain("LinkReference");
    expect(find(doc, "Paragraph")).toEqual(["Paragraph[6,19]", "Paragraph[21,26]"]);
  });

  it("leaves normal link references alone", () => {
    expect(names("[ref]: https://example.com")).toContain("LinkReference");
  });
});

describe("callouts and highlight", () => {
  it("marks a callout at the start of a blockquote", () => {
    expect(find("> [!NOTE] Title\n> body", "CalloutMark")).toEqual(["CalloutMark[2,9]"]);
    expect(find("> [!warning]\n> body", "CalloutMark")).toEqual(["CalloutMark[2,12]"]);
    expect(names("> text [!NOTE]")).not.toContain("CalloutMark");
  });

  it("parses ==highlight== but not spaced equals", () => {
    expect(find("==hi== a == b", "Highlight")).toEqual(["Highlight[0,6]"]);
    expect(names("a == b == c")).not.toContain("Highlight");
  });

  it("keeps GFM working", () => {
    const n = names("| a | b |\n| - | - |\n| 1 | 2 |\n\n- [ ] task\n\n~~s~~ https://x.org");
    for (const name of ["Table", "Task", "TaskMarker", "Strikethrough", "URL"]) expect(n).toContain(name);
  });
});
