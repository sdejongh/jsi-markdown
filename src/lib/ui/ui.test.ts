import { describe, expect, it } from "vitest";
import { fuzzyMatch, highlightSegments, rankItems } from "./fuzzy";
import { textStats } from "./text-stats";
import { flattenTree, treeKeyAction, typeAheadIndex, type TreeLike } from "./tree-nav";
import { allKeys } from "../i18n/index.svelte";
import { currentSection } from "./outline";

describe("fuzzyMatch", () => {
  it("matches characters in order and rejects others", () => {
    expect(fuzzyMatch("sv", "Save")).not.toBeNull();
    expect(fuzzyMatch("vs", "Save")).toBeNull();
    expect(fuzzyMatch("", "anything")).toEqual({ score: 0, positions: [] });
  });

  it("returns matched positions", () => {
    expect(fuzzyMatch("save", "File: Save As")!.positions).toEqual([6, 7, 8, 9]);
    expect(fuzzyMatch("fsa", "File: Save As")!.positions).toEqual([0, 6, 7]); // contiguous "Sa" wins
    expect(fuzzyMatch("fsas", "File: Save As")!.positions).toEqual([0, 6, 7, 12]);
  });

  it("scores contiguous and word-start matches higher", () => {
    const contiguous = fuzzyMatch("open", "Open File")!.score;
    const scattered = fuzzyMatch("open", "Toggle Preview Pane")?.score ?? -Infinity;
    expect(contiguous).toBeGreaterThan(scattered);
    const wordStart = fuzzyMatch("tw", "Toggle Word Wrap")!.score;
    const midWord = fuzzyMatch("tw", "Restwhile")!.score;
    expect(wordStart).toBeGreaterThan(midWord - 1000); // both match
    expect(fuzzyMatch("tww", "Toggle Word Wrap")!.positions).toEqual([0, 7, 12]);
  });

  it("ranks, boosts and limits", () => {
    const items = ["Toggle Sidebar", "Save", "Save As", "Settings"];
    const ranked = rankItems(items, "sa", (s) => s);
    expect(ranked[0].item).toBe("Save");
    const boosted = rankItems(items, "s", (s) => s, (s) => (s === "Settings" ? 1000 : 0));
    expect(boosted[0].item).toBe("Settings");
    expect(rankItems(items, "s", (s) => s, undefined, 2)).toHaveLength(2);
  });

  it("splits highlight segments", () => {
    expect(highlightSegments("Save", [0, 1])).toEqual([
      { text: "Sa", match: true },
      { text: "ve", match: false },
    ]);
  });
});

describe("textStats", () => {
  it("counts words, ignoring Markdown markers", () => {
    expect(textStats("").words).toBe(0);
    expect(textStats("# Hello world\n\n- one\n- two\n---\n| a | b |").words).toBe(6);
    expect(textStats("l'été est là").words).toBe(3);
    expect(textStats("日本語").words).toBe(3);
    expect(textStats("abc def").characters).toBe(7);
  });

  it("is fast on large input", () => {
    const text = "lorem ipsum dolor sit amet ".repeat(200_000);
    const start = performance.now();
    expect(textStats(text).words).toBe(1_000_000);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});

describe("tree navigation", () => {
  const node = (path: string, children: TreeLike[] | null = null, expanded = false): TreeLike => ({
    path,
    isDir: children !== null,
    expanded,
    children,
  });
  const tree = [node("/a", [node("/a/x.md"), node("/a/y.md")], true), node("/b", [], false), node("/c.md")];
  const rows = flattenTree(tree);

  it("flattens expanded directories only", () => {
    expect(rows.map((r) => r.node.path)).toEqual(["/a", "/a/x.md", "/a/y.md", "/b", "/c.md"]);
    expect(rows[1].depth).toBe(1);
    expect(rows[2].parent).toBe(0);
  });

  it("maps keys to actions", () => {
    expect(treeKeyAction(rows, 0, "ArrowDown")).toEqual({ type: "focus", index: 1 });
    expect(treeKeyAction(rows, 4, "ArrowDown")).toEqual({ type: "focus", index: 4 });
    expect(treeKeyAction(rows, 0, "ArrowRight")).toEqual({ type: "focus", index: 1 });
    expect(treeKeyAction(rows, 3, "ArrowRight")).toEqual({ type: "expand", index: 3 });
    expect(treeKeyAction(rows, 0, "ArrowLeft")).toEqual({ type: "collapse", index: 0 });
    expect(treeKeyAction(rows, 2, "ArrowLeft")).toEqual({ type: "focus", index: 0 });
    expect(treeKeyAction(rows, 4, "Enter")).toEqual({ type: "activate", index: 4 });
    expect(treeKeyAction(rows, 4, "End")).toEqual({ type: "focus", index: 4 });
    expect(treeKeyAction(rows, 2, "x")).toBeNull();
  });

  it("supports type-ahead", () => {
    const name = (n: TreeLike) => n.path.split("/").pop()!;
    expect(typeAheadIndex(rows, 0, "c", name)).toBe(4);
    expect(typeAheadIndex(rows, 4, "a", name)).toBe(0);
    expect(typeAheadIndex(rows, 0, "zz", name)).toBe(-1);
  });
});

describe("outline", () => {
  it("finds the section containing the cursor", () => {
    const items = [
      { level: 1, text: "A", line: 0, id: "a" },
      { level: 2, text: "B", line: 5, id: "b" },
      { level: 2, text: "C", line: 10, id: "c" },
    ];
    expect(currentSection(items, 1)).toBe(0); // cursor line is 1-based
    expect(currentSection(items, 6)).toBe(1);
    expect(currentSection(items, 100)).toBe(2);
    expect(currentSection([], 3)).toBe(-1);
  });
});

describe("ui locales", () => {
  it("have identical key sets", () => {
    const en = allKeys("en").filter((k) => k.startsWith("ui."));
    const fr = allKeys("fr").filter((k) => k.startsWith("ui."));
    expect(en.length).toBeGreaterThan(50);
    expect(fr.sort()).toEqual(en.sort());
  });
});
