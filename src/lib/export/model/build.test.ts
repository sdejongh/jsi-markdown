import { describe, expect, it } from "vitest";
import { buildBlocks, normalizeInlines, plainText } from "./build";
import { blocksFor } from "./test-utils";
import type { Block, Inline } from "./types";

function only<T extends Block["type"]>(blocks: Block[], type: T): Extract<Block, { type: T }> {
  const found = blocks.filter((b) => b.type === type);
  expect(found).toHaveLength(1);
  return found[0] as Extract<Block, { type: T }>;
}

function texts(inlines: Inline[]): { text: string; marks: object }[] {
  return inlines.filter((i) => i.type === "text").map((i) => ({ text: (i as { text: string }).text, marks: (i as { marks: object }).marks }));
}

describe("DOM -> model", () => {
  it("headings keep level, id and text", async () => {
    const blocks = await blocksFor("# Hello *World*\n\n###### Deep\n");
    expect(blocks[0]).toMatchObject({ type: "heading", level: 1, id: "hello-world" });
    expect(plainText((blocks[0] as Extract<Block, { type: "heading" }>).inlines)).toBe("Hello World");
    expect(blocks[1]).toMatchObject({ type: "heading", level: 6, id: "deep" });
  });

  it("inline formatting becomes marks", async () => {
    const blocks = await blocksFor("**b** *i* ~~s~~ `c  d` <mark>m</mark> H<sub>2</sub>O x<sup>2</sup> <kbd>K</kbd> <u>u</u>\n");
    const runs = texts((blocks[0] as Extract<Block, { type: "paragraph" }>).inlines);
    const find = (t: string) => runs.find((r) => r.text === t)?.marks;
    expect(find("b")).toEqual({ bold: true });
    expect(find("i")).toEqual({ italic: true });
    expect(find("s")).toEqual({ strike: true });
    expect(find("c  d")).toEqual({ code: true });
    expect(find("m")).toEqual({ mark: true });
    expect(find("2")).toBeTruthy();
    expect(find("K")).toEqual({ kbd: true });
    expect(find("u")).toEqual({ underline: true });
  });

  it("hard breaks, links and internal links", async () => {
    const blocks = await blocksFor("a\\\nb [x](https://e.com) [y](#sec)\n");
    const inlines = (blocks[0] as Extract<Block, { type: "paragraph" }>).inlines;
    expect(inlines.map((i) => i.type)).toEqual(["text", "break", "text", "link", "text", "link"]);
    expect(inlines[3]).toMatchObject({ href: "https://e.com" });
    expect(inlines[5]).toMatchObject({ href: "#sec" });
  });

  it("lists: nesting, ordered start, task items", async () => {
    const blocks = await blocksFor("3. a\n4. b\n   - c\n     - d\n\n- [x] done\n- [ ] todo\n");
    const ordered = blocks[0] as Extract<Block, { type: "list" }>;
    expect(ordered).toMatchObject({ ordered: true, start: 3 });
    const nested = ordered.items[1].blocks[1] as Extract<Block, { type: "list" }>;
    expect(nested).toMatchObject({ type: "list", ordered: false });
    expect(nested.items[0].blocks[1]).toMatchObject({ type: "list" });
    const tasks = blocks[1] as Extract<Block, { type: "list" }>;
    expect(tasks.items.map((i) => i.checked)).toEqual([true, false]);
    expect(plainText((tasks.items[0].blocks[0] as Extract<Block, { type: "paragraph" }>).inlines)).toBe("done");
  });

  it("definition lists, quotes and callouts", async () => {
    const blocks = await blocksFor("Term\n: Def\n\n> outer\n>\n> > inner\n\n> [!TIP]\n> Be **nice**\n");
    const dl = only(blocks, "deflist");
    expect(plainText(dl.items[0].term)).toBe("Term");
    expect(dl.items[0].definitions).toHaveLength(1);
    const quote = only(blocks, "quote");
    expect(quote.blocks[1]).toMatchObject({ type: "quote" });
    const callout = only(blocks, "callout");
    expect(callout.kind).toBe("tip");
    expect(plainText(callout.title)).toBe("Tip");
    expect(callout.blocks[0]).toMatchObject({ type: "paragraph" });
  });

  it("code blocks keep lines, indentation and token colours", async () => {
    const blocks = await blocksFor("```js\nconst a = 1;\n  // two spaces\n\nend\n```\n");
    const code = only(blocks, "code");
    expect(code.lang).toBe("js");
    expect(code.lines).toHaveLength(4);
    expect(plainText(code.lines[1])).toBe("// two spaces");
    expect((code.lines[1][0] as { text: string }).text.startsWith("  ")).toBe(true);
    expect(code.lines[2]).toEqual([]);
    const keyword = code.lines[0].find((i) => i.type === "text" && i.text === "const");
    expect(keyword).toMatchObject({ marks: { color: "D73A49" } });
  });

  it("tables: header rows, alignment, inline formatting", async () => {
    const blocks = await blocksFor("| a | b | c |\n|:--|:-:|--:|\n| **x** | y | z |\n");
    const table = only(blocks, "table");
    expect(table.headerRows).toBe(1);
    expect(table.columns).toEqual(["left", "center", "right"]);
    expect(table.rows[1][0].inlines[0]).toMatchObject({ marks: { bold: true } });
  });

  it("math keeps TeX and MathML; mermaid keeps its source; hr; toc", async () => {
    const blocks = await blocksFor("[TOC]\n\n# A\n\nInline $x^2$\n\n$$\\frac{1}{2}$$\n\n```mermaid\ngraph TD; A-->B\n```\n\n---\n\n## B\n");
    const toc = only(blocks, "toc");
    expect(toc.entries.map((e) => [e.level, e.text, e.id])).toEqual([
      [1, "A", "a"],
      [2, "B", "b"],
    ]);
    const paragraph = blocks.find((b) => b.type === "paragraph") as Extract<Block, { type: "paragraph" }>;
    const inline = paragraph.inlines.find((i) => i.type === "math") as Extract<Inline, { type: "math" }>;
    expect(inline.math).toMatchObject({ tex: "x^2", display: false });
    expect(inline.math.mathml?.children[0].tag).toBe("msup");
    const display = only(blocks, "math");
    expect(display.math.display).toBe(true);
    expect(display.math.mathml?.children[0].tag).toBe("mfrac");
    expect(only(blocks, "diagram").source).toContain("A-->B");
    expect(only(blocks, "hr")).toBeTruthy();
  });

  it("footnotes become inline notes and the footnote section disappears", async () => {
    const blocks = await blocksFor("Text[^1] more.\n\n[^1]: The *note*.\n");
    expect(blocks).toHaveLength(1);
    const inlines = (blocks[0] as Extract<Block, { type: "paragraph" }>).inlines;
    const note = inlines.find((i) => i.type === "footnote") as Extract<Inline, { type: "footnote" }>;
    expect(plainText((note.blocks[0] as Extract<Block, { type: "paragraph" }>).inlines)).toBe("The note.");
    expect(JSON.stringify(note)).not.toContain("↩");
  });

  it("images keep src and alt; paragraphs with only images are centred", async () => {
    const blocks = await blocksFor("![Alt text](pic.png \"T\")\n");
    expect(blocks[0]).toMatchObject({ type: "paragraph", align: "center", inlines: [{ type: "image", src: "pic.png", alt: "Alt text", title: "T" }] });
  });

  it("unknown and raw HTML elements degrade to their content", async () => {
    const blocks = await blocksFor("<details><summary>Sum</summary>\n\nHidden **text**\n\n</details>\n\n<custom-tag>inline <b>bold</b></custom-tag>\n");
    const all = JSON.stringify(blocks);
    expect(all).toContain("Sum");
    expect(all).toContain("Hidden");
    expect(all).toContain("inline");
  });

  it("survives pathological nesting", () => {
    const root = document.createElement("div");
    let html = "";
    for (let i = 0; i < 500; i++) html += "<blockquote>";
    html += "deep";
    root.innerHTML = html;
    const blocks = buildBlocks(root);
    expect(JSON.stringify(blocks)).toContain("deep");
  });

  it("normalizeInlines collapses spaces and trims around breaks", () => {
    const out = normalizeInlines([
      { type: "text", text: " a ", marks: {} },
      { type: "text", text: " b", marks: {} },
      { type: "text", text: " ", marks: {} },
      { type: "break" },
      { type: "text", text: " c ", marks: {} },
    ]);
    expect(out).toEqual([{ type: "text", text: "a b", marks: {} }, { type: "break" }, { type: "text", text: "c", marks: {} }]);
  });
});
