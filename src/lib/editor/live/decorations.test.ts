import { describe, expect, it } from "vitest";
import { EditorSelection, EditorState, type Extension, type Range } from "@codemirror/state";
import { Decoration, EditorView } from "@codemirror/view";
import { ensureSyntaxTree } from "@codemirror/language";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { livePreview, markdownParserExtensions, toggleCheckboxAt } from "./index";
import { buildInlineDecorations } from "./inline";
import { blockField, buildBlockDecorations, revealKey, scanBlocks } from "./blocks";
import { liveOptions, setFocused, type SelRange } from "./state";
import { buildTableModel } from "./render/table";

function makeState(doc: string, extra: Extension = []) {
  const state = EditorState.create({
    doc,
    extensions: [markdown({ base: markdownLanguage, extensions: [markdownParserExtensions] }), livePreview(), extra],
  });
  ensureSyntaxTree(state, doc.length, 5000);
  return state;
}

/** Cursor marker `|` in the document gives the reveal range. */
function setup(source: string) {
  const at = source.indexOf("|");
  const doc = at >= 0 ? source.slice(0, at) + source.slice(at + 1) : source;
  const state = makeState(doc);
  const ranges: SelRange[] = at >= 0 ? [{ from: at, to: at }] : [];
  return { state, doc, ranges };
}

interface Summary {
  hidden: string[];
  widgets: string[];
  marks: string[];
  lines: string[];
  atomic: number;
}

function inline(source: string): Summary {
  const { state, doc, ranges } = setup(source);
  const res = buildInlineDecorations(state, {
    visible: [{ from: 0, to: doc.length }],
    ranges,
    replaced: new Set(),
    options: state.facet(liveOptions),
    emoji: { rocket: "R" },
  });
  return summarize(doc, res.decorations, res.atomic.length);
}

function summarize(doc: string, decos: Range<Decoration>[], atomic = 0): Summary {
  const s: Summary = { hidden: [], widgets: [], marks: [], lines: [], atomic };
  for (const r of decos) {
    const spec = r.value.spec as { widget?: object; class?: string; attributes?: { class?: string }; block?: boolean };
    const text = doc.slice(r.from, r.to);
    if (r.from === r.to && spec.attributes?.class !== undefined && !spec.widget) {
      s.lines.push(`${doc.slice(0, r.from).split("\n").length}:${spec.attributes.class}`);
    } else if (spec.widget) s.widgets.push(`${spec.widget.constructor.name}:${text}`);
    else if (spec.class) s.marks.push(`${spec.class}:${text}`);
    else if (spec.attributes?.class) s.marks.push(`${spec.attributes.class}:${text}`);
    else s.hidden.push(text);
  }
  return s;
}

describe("inline decorations", () => {
  it("hides heading marks unless the cursor is on the heading", () => {
    expect(inline("# Title\n\ntext|").hidden).toEqual(["# "]);
    expect(inline("# Title\n\ntext|").lines).toContain("1:cm-lp-heading cm-lp-h1");
    expect(inline("# Ti|tle\n\ntext").hidden).toEqual([]);
    expect(inline("## A ##\n\n|").hidden).toEqual(["## ", " ##"]);
  });

  it("handles setext headings", () => {
    const s = inline("Title\n=====\n\n|");
    expect(s.hidden).toEqual(["====="]);
    expect(s.lines).toEqual(["1:cm-lp-heading cm-lp-h1", "2:cm-lp-setext-underline"]);
    expect(inline("Title\n==|===\n").hidden).toEqual([]);
  });

  it("hides emphasis markers and reveals the touched element only", () => {
    const s = inline("**bold** *em* ~~del~~ ==hl== `code`\n|");
    expect(s.hidden).toEqual(["**", "**", "*", "*", "~~", "~~", "==", "==", "`", "`"]);
    expect(s.marks).toEqual([
      "cm-lp-strong:bold",
      "cm-lp-em:em",
      "cm-lp-strike:del",
      "cm-lp-highlight:hl",
      "cm-lp-inline-code:code",
    ]);
    const r = inline("**bo|ld** *em*");
    expect(r.hidden).toEqual(["*", "*"]);
    expect(r.marks).toContain("cm-lp-strong:**bold**");
  });

  it("reveals at the element boundary (inclusive)", () => {
    expect(inline("a |**b** c").hidden).toEqual([]);
    expect(inline("a **b**| c").hidden).toEqual([]);
    expect(inline("a| **b** c").hidden).toEqual(["**", "**"]);
  });

  it("renders links as their text", () => {
    const s = inline('[text](https://x.org "t") <https://y.org> https://z.org\n|');
    expect(s.hidden).toEqual(["[", '](https://x.org "t")', "<", ">"]);
    expect(s.marks).toEqual(["cm-lp-link:text", "cm-lp-link:https://y.org", "cm-lp-link cm-lp-bare-url:https://z.org"]);
    expect(inline("[te|xt](u)").hidden).toEqual([]);
  });

  it("only treats shortcut links with a definition as links", () => {
    expect(inline("[TODO] later\n|").hidden).toEqual([]);
    const s = inline("[ref] here\n\n[ref]: https://x.org\n|");
    expect(s.hidden).toEqual(["[", "]"]);
    expect(s.lines).toContain("3:cm-lp-link-def");
  });

  it("replaces images and inline math with widgets", () => {
    const s = inline("![alt](a.png) and $x^2$\n|");
    expect(s.widgets).toEqual(["ImageWidget:![alt](a.png)", "MathWidget:$x^2$"]);
    expect(inline("![alt](a.p|ng)").widgets).toEqual([]);
    expect(inline("$x|$").widgets).toEqual([]);
  });

  it("leaves math as source when math is disabled", () => {
    const doc = "$x$";
    const state = makeState(doc, liveOptions.of({ resolveImageUrl: (s) => s, openLink: () => {}, math: false, mermaid: true }));
    const res = buildInlineDecorations(state, {
      visible: [{ from: 0, to: doc.length }],
      ranges: [],
      replaced: new Set(),
      options: { resolveImageUrl: (s) => s, openLink: () => {}, math: false, mermaid: true },
      emoji: null,
    });
    expect(summarize(doc, res.decorations).widgets).toEqual([]);
  });

  it("hides escapes, footnote brackets and renders emoji", () => {
    const s = inline("\\* a[^1] :rocket:\n|");
    expect(s.hidden).toEqual(["\\", "[^", "]"]);
    expect(s.marks).toEqual(["cm-lp-footnote-ref:1"]);
    expect(s.widgets).toEqual(["TextWidget::rocket:"]);
  });

  it("renders task checkboxes as atomic widgets and hides the bullet", () => {
    const s = inline("- [ ] todo\n- [x] done\n|");
    expect(s.widgets).toEqual(["CheckboxWidget:[ ]", "CheckboxWidget:[x]"]);
    expect(s.atomic).toBe(2);
    expect(s.hidden).toEqual(["- ", "- "]);
    expect(s.marks).toContain("cm-lp-task-done:done");
    expect(s.lines).toContain("1:cm-lp-list-line");
  });

  it("styles bullets without replacing them", () => {
    const s = inline("- a\n  - b\n|");
    expect(s.hidden).toEqual([]);
    expect(s.marks).toContain("cm-lp-bullet cm-lp-bullet-0:-");
    expect(s.marks).toContain("cm-lp-bullet cm-lp-bullet-1:-");
    expect(inline("|- a").marks.some((m) => m.startsWith("cm-lp-bullet "))).toBe(false);
  });

  it("hides quote markers except when the cursor is in the line prefix", () => {
    const s = inline("> quote\n> more\n\n|");
    expect(s.hidden).toEqual(["> ", "> "]);
    expect(s.lines[0]).toContain("cm-lp-quote");
    expect(inline("> quote\n|> more").hidden).toEqual(["> "]);
    expect(inline("> quote\n> mo|re").hidden).toEqual(["> ", "> "]);
  });

  it("renders callouts", () => {
    const s = inline("> [!NOTE]\n> body\n\n|");
    expect(s.widgets).toEqual(["CalloutIconWidget:[!NOTE]"]);
    expect(s.lines[0]).toContain("cm-lp-callout-note");
    expect(s.lines[0]).toContain("cm-lp-callout-title");
    const titled = inline("> [!warning] Careful\n> body\n\n|");
    expect(titled.widgets).toEqual(["CalloutIconWidget:[!warning] "]);
    expect(titled.lines[0]).toContain("cm-lp-callout-warning");
  });

  it("hides code fences and shows a language label outside the block", () => {
    const s = inline("```js\nlet a;\n```\n\n|");
    expect(s.widgets).toEqual(["CodeLabelWidget:```js"]);
    expect(s.hidden).toEqual(["```"]);
    expect(s.lines).toEqual([
      "1:cm-lp-code cm-lp-code-first cm-lp-code-fence",
      "2:cm-lp-code",
      "3:cm-lp-code cm-lp-code-last cm-lp-code-fence",
    ]);
    const inside = inline("```js\nlet| a;\n```");
    expect(inside.widgets).toEqual([]);
    expect(inside.hidden).toEqual([]);
  });

  it("draws horizontal rules", () => {
    const s = inline("a\n\n---\n\n|");
    expect(s.hidden).toEqual(["---"]);
    expect(s.lines).toContain("3:cm-lp-hr");
    expect(inline("a\n\n--|-\n").hidden).toEqual([]);
  });

  it("keeps raw HTML as source", () => {
    const s = inline("a <b>x</b>\n|");
    expect(s.hidden).toEqual([]);
    expect(s.widgets).toEqual([]);
  });

  it("only decorates the visible range", () => {
    const doc = "**a**\n\n**b**";
    const state = makeState(doc);
    const res = buildInlineDecorations(state, {
      visible: [{ from: 7, to: doc.length }],
      ranges: [],
      replaced: new Set(),
      options: state.facet(liveOptions),
      emoji: null,
    });
    expect(res.decorations.every((d) => d.from >= 7)).toBe(true);
  });
});

describe("block decorations", () => {
  const doc = [
    "---", // 0
    "title: T",
    "---",
    "",
    "| a | b |",
    "| - | -: |",
    "| 1 | 2 |",
    "",
    "$$",
    "x^2",
    "$$",
    "",
    "```mermaid",
    "graph LR",
    "```",
    "",
    "```js",
    "code",
    "```",
    "",
    "- | not | aligned |",
    "  | --- | ------- |",
    "",
    "![img](a.png)",
  ].join("\n");

  it("finds the block candidates", () => {
    const state = makeState(doc);
    const c = scanBlocks(state);
    expect(c.map((x) => x.kind)).toEqual(["frontmatter", "table", "math", "mermaid"]);
    expect(c[2].content).toBe("x^2");
    expect(c[3].content).toBe("graph LR");
  });

  it("replaces blocks unless a cursor touches them", () => {
    const state = makeState(doc);
    const c = scanBlocks(state);
    const tree = state.field(blockField).tree;
    const all = buildBlockDecorations(state, c, [], tree, false);
    const kinds: string[] = [];
    all.decorations.between(0, doc.length, (from, to, d) => {
      kinds.push(`${(d.spec.widget as object).constructor.name}:${d.spec.block ? "block" : "inline"}:${from}-${to}`);
    });
    expect(kinds.length).toBe(4);
    expect(kinds.every((k) => k.includes(":block:"))).toBe(true);

    const inTable = doc.indexOf("| 1");
    const some = buildBlockDecorations(state, c, [{ from: inTable, to: inTable }], tree, false);
    expect(some.replaced.has(c[1].nodeFrom)).toBe(false);
    expect(some.replaced.size).toBe(3);

    const inMath = doc.indexOf("x^2");
    const math = buildBlockDecorations(state, c, [{ from: inMath, to: inMath }], tree, false);
    const widgets: string[] = [];
    math.decorations.between(0, doc.length, (from, to, d) => {
      if (from === to) widgets.push((d.spec.widget as object).constructor.name);
    });
    expect(widgets).toEqual(["MathBlockWidget"]); // preview under the source
  });

  it("shows an image preview when the image source is revealed", () => {
    const state = makeState(doc);
    const c = scanBlocks(state);
    const tree = state.field(blockField).tree;
    const pos = doc.indexOf("a.png");
    const res = buildBlockDecorations(state, c, [{ from: pos, to: pos }], tree, false);
    const previews: number[] = [];
    res.decorations.between(0, doc.length, (from, _to, d) => {
      if ((d.spec.widget as object).constructor.name === "ImagePreviewWidget") previews.push(from);
    });
    expect(previews).toEqual([doc.length]);
  });

  it("does not rebuild when the cursor moves inside a paragraph", () => {
    const state = makeState("para one\n\n| a |\n| - |\n\npara two");
    const c = scanBlocks(state);
    const tree = state.field(blockField).tree;
    expect(revealKey(state, c, [{ from: 1, to: 1 }], tree)).toBe(revealKey(state, c, [{ from: 3, to: 3 }], tree));
  });

  it("is driven by focus in the state field", () => {
    let state = makeState(doc, []);
    expect(state.field(blockField).replaced.size).toBe(4);
    const inTable = doc.indexOf("| 1");
    state = state.update({ selection: { anchor: inTable }, effects: setFocused.of(true) }).state;
    expect(state.field(blockField).replaced.size).toBe(3);
    state = state.update({ effects: setFocused.of(false) }).state;
    expect(state.field(blockField).replaced.size).toBe(4);
  });

  it("stops vertical keyboard motion inside a rendered block", () => {
    const d = "above\n| a | b |\n| - | - |\n| 1 | 2 |\n\nbelow";
    let state = makeState(d);
    const below = d.indexOf("\n\nbelow") + 1;
    state = state.update({ selection: { anchor: below }, userEvent: "select.pointer" }).state;
    // A vertical motion that skipped the table (line 5 -> line 1) stops on its last line.
    const tr = state.update({ selection: EditorSelection.cursor(1), userEvent: "select" });
    expect(tr.state.doc.lineAt(tr.state.selection.main.head).number).toBe(4);
    // Pointer selections are untouched.
    const click = state.update({ selection: EditorSelection.cursor(1), userEvent: "select.pointer" });
    expect(click.state.selection.main.head).toBe(1);
  });
});

describe("table model", () => {
  it("reads alignment, cells and click columns", () => {
    const m = buildTableModel("| a | **b** | c |\n| :- | :-: | -: |\n| 1 |  | 3 |");
    expect(m.align).toEqual(["left", "center", "right"]);
    expect(m.header.map((c) => m.text.slice(c.from, c.to))).toEqual(["a", "**b**", "c"]);
    expect(m.rows[0].length).toBe(3);
    expect(m.rows[0][1].from).toBe(-1);
    expect(m.rows[0][2]).toMatchObject({ line: 2, col: 9 });
  });

  it("strips blockquote prefixes but maps columns to the original lines", () => {
    const m = buildTableModel("> | a | b |\n> | - | - |\n> | 1 | 2 |");
    expect(m.header.map((c) => m.text.slice(c.from, c.to))).toEqual(["a", "b"]);
    expect(m.rows[0][1]).toMatchObject({ line: 2, col: 8 });
  });

  it("renders cells safely from the syntax tree", async () => {
    const { renderTable } = await import("./render/table");
    const m = buildTableModel('| <img src=x onerror=alert(1)> | **b** |\n| - | - |\n| [l](u) | `c` |');
    const el = renderTable(m, { math: false });
    expect(el.querySelector("img")).toBeNull();
    expect(el.querySelector("th")!.textContent).toBe("<img src=x onerror=alert(1)>");
    expect(el.querySelector("strong")!.textContent).toBe("b");
    expect(el.querySelector(".cm-lp-link")!.getAttribute("data-href")).toBe("u");
    expect(el.querySelector("code")!.textContent).toBe("c");
  });
});

describe("checkbox toggle", () => {
  it("toggles the task marker in the document", () => {
    const doc = "- [ ] a\n- [x] b";
    const view = new EditorView({ state: makeState(doc), parent: document.body });
    expect(toggleCheckboxAt(view, 2)).toBe(true);
    expect(view.state.doc.toString()).toBe("- [x] a\n- [x] b");
    expect(toggleCheckboxAt(view, 10)).toBe(true);
    expect(view.state.doc.toString()).toBe("- [x] a\n- [ ] b");
    expect(toggleCheckboxAt(view, 0)).toBe(false);
    view.destroy();
  });

  it("does nothing in a read-only editor", () => {
    const view = new EditorView({ state: makeState("- [ ] a", EditorState.readOnly.of(true)), parent: document.body });
    expect(toggleCheckboxAt(view, 2)).toBe(false);
    expect(view.state.doc.toString()).toBe("- [ ] a");
    view.destroy();
  });

  it("never modifies the document by itself", () => {
    const doc = "# T\n\n- [ ] a\n\n| a |\n| - |\n\n$$\nx\n$$\n";
    const view = new EditorView({ state: makeState(doc), parent: document.body });
    view.dispatch({ selection: { anchor: 3 }, effects: setFocused.of(true) });
    view.dispatch({ selection: { anchor: doc.length } });
    expect(view.state.doc.toString()).toBe(doc);
    view.destroy();
  });
});
