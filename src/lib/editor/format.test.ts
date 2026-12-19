import { describe, expect, it } from "vitest";
import { EditorSelection, EditorState } from "@codemirror/state";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import * as fmt from "./format";

/**
 * Build a state from a template where `|` marks a cursor and `«` ... `»`
 * marks a selection (anchor at `«`). Several markers = several ranges.
 */
function stateOf(template: string): EditorState {
  let doc = "";
  const ranges = [];
  let anchor: number | null = null;
  for (const ch of template) {
    if (ch === "|") ranges.push(EditorSelection.cursor(doc.length));
    else if (ch === "«") anchor = doc.length;
    else if (ch === "»") {
      ranges.push(EditorSelection.range(anchor!, doc.length));
      anchor = null;
    } else doc += ch;
  }
  return EditorState.create({
    doc,
    selection: ranges.length ? EditorSelection.create(ranges) : undefined,
    extensions: [EditorState.allowMultipleSelections.of(true), markdown({ base: markdownLanguage })],
  });
}

/** Render a state back to the template notation. */
function render(state: EditorState): string {
  const marks: { pos: number; text: string }[] = [];
  for (const range of state.selection.ranges) {
    if (range.empty) marks.push({ pos: range.head, text: "|" });
    else {
      marks.push({ pos: range.from, text: "«" });
      marks.push({ pos: range.to, text: "»" });
    }
  }
  marks.sort((a, b) => b.pos - a.pos || (a.text === "«" ? 1 : -1));
  let doc = state.doc.toString();
  for (const mark of marks) doc = doc.slice(0, mark.pos) + mark.text + doc.slice(mark.pos);
  return doc;
}

function run(formatter: fmt.Formatter, template: string): string | null {
  const state = stateOf(template);
  const spec = formatter(state);
  return spec ? render(state.update(spec).state) : null;
}

describe("inline toggles", () => {
  const bold = fmt.toggleInline("bold");
  const italic = fmt.toggleInline("italic");

  it("wraps and unwraps a selection", () => {
    expect(run(bold, "a «word» b")).toBe("a **«word»** b");
    expect(run(bold, "a **«word»** b")).toBe("a «word» b");
    expect(run(bold, "a «**word**» b")).toBe("a «word» b");
  });

  it("keeps whitespace outside the markers", () => {
    expect(run(bold, "a« word »b")).toBe("a **«word»** b");
  });

  it("acts on the word under the cursor", () => {
    expect(run(bold, "a wo|rd b")).toBe("a **wo|rd** b");
    expect(run(bold, "a **wo|rd** b")).toBe("a wo|rd b");
  });

  it("inserts an empty pair without a word, and removes it again", () => {
    expect(run(bold, "a | b")).toBe("a **|** b");
    expect(run(bold, "a **|** b")).toBe("a | b");
  });

  it("combines bold and italic", () => {
    expect(run(italic, "**«word»**")).toBe("***«word»***");
    expect(run(bold, "*«word»*")).toBe("***«word»***");
    expect(run(italic, "***«word»***")).toBe("**«word»**");
    expect(run(bold, "***«word»***")).toBe("*«word»*");
    expect(run(italic, "*«word»*")).toBe("«word»");
    expect(run(italic, "_«word»_")).toBe("«word»");
  });

  it("toggles each line of a multi-line selection", () => {
    expect(run(bold, "«one\n\ntwo»")).toBe("«**one**\n\n**two**»");
    expect(run(bold, "«**one**\ntwo»")).toBe("«one\n**two**»");
  });

  it("works with multiple cursors", () => {
    expect(run(bold, "«a» and «b»")).toBe("**«a»** and **«b»**");
    expect(run(italic, "fo|o ba|r")).toBe("*fo|o* *ba|r*");
  });

  it("handles strikethrough, code and math", () => {
    expect(run(fmt.toggleInline("strikethrough"), "«x»")).toBe("~~«x»~~");
    expect(run(fmt.toggleInline("strikethrough"), "~~«x»~~")).toBe("«x»");
    expect(run(fmt.toggleInline("code"), "«x»")).toBe("`«x»`");
    expect(run(fmt.toggleInline("code"), "`«x»`")).toBe("«x»");
    expect(run(fmt.toggleInline("code"), "«a`b»")).toBe("``«a`b»``");
    expect(run(fmt.toggleInline("math"), "«x^2»")).toBe("$«x^2»$");
    expect(run(fmt.toggleInline("math"), "$«x^2»$")).toBe("«x^2»");
  });
});

describe("headings", () => {
  it("sets, replaces and toggles off a level", () => {
    expect(run(fmt.setHeading(2), "Ti|tle")).toBe("## Ti|tle");
    expect(run(fmt.setHeading(2), "# Ti|tle")).toBe("## Ti|tle");
    expect(run(fmt.setHeading(2), "## Ti|tle")).toBe("Ti|tle");
    expect(run(fmt.setHeading(0), "### Ti|tle")).toBe("Ti|tle");
    expect(run(fmt.setHeading(0), "Ti|tle")).toBeNull();
  });

  it("applies to every selected line", () => {
    expect(run(fmt.setHeading(1), "«a\nb»")).toBe("# «a\n# b»");
    expect(run(fmt.setHeading(1), "# «a\n# b»")).toBe("«a\nb»");
  });

  it("increases and decreases levels", () => {
    expect(run(fmt.shiftHeading(1), "te|xt")).toBe("###### te|xt");
    expect(run(fmt.shiftHeading(1), "## te|xt")).toBe("# te|xt");
    expect(run(fmt.shiftHeading(1), "# te|xt")).toBeNull();
    expect(run(fmt.shiftHeading(-1), "# te|xt")).toBe("## te|xt");
    expect(run(fmt.shiftHeading(-1), "###### te|xt")).toBe("te|xt");
    expect(run(fmt.shiftHeading(-1), "te|xt")).toBeNull();
  });
});

describe("blocks", () => {
  it("toggles blockquotes on all lines", () => {
    expect(run(fmt.toggleBlockquote, "«a\n\nb»")).toBe("> «a\n>\n> b»");
    expect(run(fmt.toggleBlockquote, "> «a\n>\n> b»")).toBe("«a\n\nb»");
    expect(run(fmt.toggleBlockquote, "|")).toBe(">|");
  });

  it("toggles and converts lists", () => {
    expect(run(fmt.toggleList("bullet"), "«a\nb»")).toBe("- «a\n- b»");
    expect(run(fmt.toggleList("bullet"), "- «a\n- b»")).toBe("«a\nb»");
    expect(run(fmt.toggleList("ordered"), "- «a\n- b»")).toBe("1. «a\n2. b»");
    expect(run(fmt.toggleList("ordered"), "1. «a\n2. b»")).toBe("«a\nb»");
    expect(run(fmt.toggleList("task"), "- «a»")).toBe("- [ ] «a»");
    expect(run(fmt.toggleList("task"), "- [ ] «a»")).toBe("«a»");
    expect(run(fmt.toggleList("bullet"), "  in|dented")).toBe("  - in|dented");
    expect(run(fmt.toggleList("bullet"), "|")).toBe("- |");
  });

  it("toggles task state", () => {
    expect(run(fmt.toggleTask, "- [ ] do|ne")).toBe("- [x] do|ne");
    expect(run(fmt.toggleTask, "- [x] do|ne")).toBe("- [ ] do|ne");
    expect(run(fmt.toggleTask, "- it|em")).toBe("- [ ] it|em");
    expect(run(fmt.toggleTask, "pla|in")).toBe("- [ ] pla|in");
    expect(run(fmt.toggleTask, "|")).toBeNull();
  });

  it("wraps and unwraps code blocks", () => {
    expect(run(fmt.toggleCodeBlock, "«a\nb»")).toBe("```|\na\nb\n```");
    expect(run(fmt.toggleCodeBlock, "|")).toBe("```\n|\n```");
    expect(run(fmt.toggleCodeBlock, "```js\nco|de\n```")).toBe("co|de");
  });
});

describe("links", () => {
  it("wraps text, URLs and words, and unlinks", () => {
    expect(run(fmt.toggleLink, "«text»")).toBe("[text](|)");
    expect(run(fmt.toggleLink, "«https://x.org»")).toBe("[|](https://x.org)");
    expect(run(fmt.toggleLink, "|")).toBe("[|]()");
    expect(run(fmt.toggleLink, "a [te|xt](u) b")).toBe("a «text» b");
    expect(run(fmt.toggleLink, "wo|rd")).toBe("[word](|)");
  });
});

describe("clear formatting", () => {
  it("strips inline and line markup", () => {
    expect(fmt.stripInline("**a** _b_ ~~c~~ `d` [e](f) snake_case_name")).toBe("a b c d e snake_case_name");
    expect(run(fmt.clearFormatting, "## **Ti|tle**")).toBe("Ti|tle");
    expect(run(fmt.clearFormatting, "> - [x] «*a*»")).toBe("> - [x] «a»");
    expect(run(fmt.clearFormatting, "pla|in")).toBeNull();
  });
});

describe("insertions", () => {
  it("inserts a table skeleton and selects the first header", () => {
    const result = run(fmt.insertTable(["A", "B", "C"]), "|");
    expect(result).toBe("| «A»   | B   | C   |\n| --- | --- | --- |\n|     |     |     |\n|     |     |     |");
  });

  it("puts blocks on their own lines", () => {
    expect(run(fmt.insertHorizontalRule, "text|")).toBe("text\n\n---|");
    expect(run(fmt.insertHorizontalRule, "a\n|\nb")).toBe("a\n\n---|\n\nb");
    expect(run(fmt.insertMathBlock, "|")).toBe("$$\n|\n$$");
    expect(run(fmt.insertCallout(), "|")).toBe("> [!NOTE]\n> |");
    expect(run(fmt.insertToc, "|")).toBe("[TOC]|");
  });

  it("inserts images with the caret where the user types next", () => {
    expect(run(fmt.insertImage, "|")).toBe("![|]()");
    expect(run(fmt.insertImage, "«alt»")).toBe("![alt](|)");
    expect(run(fmt.insertImage, "«https://x.org/a.png»")).toBe("![|](https://x.org/a.png)");
  });

  it("numbers footnotes", () => {
    expect(run(fmt.insertFootnote, "a[^1] b|\n\n[^1]: x")).toBe("a[^1] b[^2]\n\n[^1]: x\n\n[^2]: |");
  });

  it("formats dates as ISO", () => {
    expect(fmt.isoDate(new Date(2026, 0, 5))).toBe("2026-01-05");
  });
});

describe("line helpers", () => {
  it("joins lines", () => {
    expect(run(fmt.joinLines, "a|\n   b")).toBe("a| b");
    expect(run(fmt.joinLines, "«a\nb\nc»")).toBe("«a b c»");
  });

  it("inserts a line above with the same indentation", () => {
    expect(run(fmt.insertLineAbove, "  a|b")).toBe("  |\n  ab");
  });

  it("transforms case", () => {
    expect(run(fmt.transformCase(true), "«abc» d")).toBe("«ABC» d");
    expect(run(fmt.transformCase(false), "W|ORD")).toBe("w|ord");
    expect(run(fmt.transformCase(true), "|")).toBeNull();
  });
});
