import { describe, expect, it } from "vitest";
import { EditorSelection, EditorState } from "@codemirror/state";
import { displayWidth, formatTable, formatTableLines, isDelimiterRow, splitRow } from "./table";

describe("table helpers", () => {
  it("splits rows with escapes and code spans", () => {
    expect(splitRow("| a | b |")).toEqual(["a", "b"]);
    expect(splitRow("a | b")).toEqual(["a", "b"]);
    expect(splitRow("| a \\| b | `x|y` |")).toEqual(["a \\| b", "`x|y`"]);
    expect(splitRow("| a | |")).toEqual(["a", ""]);
  });

  it("recognises delimiter rows", () => {
    expect(isDelimiterRow("|---|:--:|--:|")).toBe(true);
    expect(isDelimiterRow("| a | b |")).toBe(false);
  });

  it("measures wide characters as two columns", () => {
    expect(displayWidth("abc")).toBe(3);
    expect(displayWidth("日本")).toBe(4);
    expect(displayWidth("é")).toBe(1);
  });
});

describe("formatTableLines", () => {
  it("aligns columns and respects the alignment row", () => {
    expect(formatTableLines(["|a|bbb|c|", "|:-|:-:|-:|", "|long text|x|1|"])).toEqual([
      "| a         |  bbb  |   c |",
      "| :-------- | :---: | --: |",
      "| long text |   x   |   1 |",
    ]);
  });

  it("pads missing cells and handles CJK", () => {
    expect(formatTableLines(["| 名前 | b |", "|---|---|", "| x |"])).toEqual([
      "| 名前 | b   |",
      "| ---- | --- |",
      "| x    |     |",
    ]);
  });

  it("rejects non tables", () => {
    expect(formatTableLines(["| a |", "| b |"])).toBeNull();
  });
});

describe("formatTable", () => {
  it("formats the table under the cursor and keeps the caret in its cell", () => {
    const doc = "intro\n\n|a|b|\n|-|-|\n|1|22|\n\nafter";
    const cursor = doc.indexOf("22") + 1;
    const state = EditorState.create({ doc, selection: EditorSelection.cursor(cursor) });
    const spec = formatTable(state)!;
    const next = state.update(spec).state;
    expect(next.doc.toString()).toBe("intro\n\n| a   | b   |\n| --- | --- |\n| 1   | 22  |\n\nafter");
    const line = next.doc.lineAt(next.selection.main.head);
    expect(line.text).toBe("| 1   | 22  |");
    expect(next.selection.main.head - line.from).toBe(8);
    // Already formatted: nothing to do.
    expect(formatTable(next)).toBeNull();
  });

  it("returns null outside of a table", () => {
    const state = EditorState.create({ doc: "plain | text" });
    expect(formatTable(state)).toBeNull();
  });
});
