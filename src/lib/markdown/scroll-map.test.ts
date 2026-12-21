import { describe, expect, it } from "vitest";
import { lineAt, lineElement, positionAt, topOfLine, topOfPosition, type LineAnchor } from "./scroll-map";

const anchors: LineAnchor[] = [
  { line: 0, top: 0 },
  { line: 10, top: 100 },
  { line: 12, top: 300 },
  { line: 40, top: 900 },
];

describe("scroll map", () => {
  it("interpolates between anchors", () => {
    expect(lineAt(anchors, 50)).toBe(5);
    expect(lineAt(anchors, 200)).toBe(11);
    expect(lineAt(anchors, 900)).toBe(40);
    expect(lineAt(anchors, 5000)).toBe(40);
    expect(lineAt(anchors, -20)).toBe(0);
  });

  it("is the inverse of topOfLine", () => {
    for (const line of [0, 3.5, 10, 11, 12, 20, 39.9, 40]) {
      expect(lineAt(anchors, topOfLine(anchors, line))).toBeCloseTo(line, 6);
    }
  });

  it("handles no anchors", () => {
    expect(lineAt([], 100)).toBe(0);
    expect(topOfLine([], 4)).toBe(0);
  });
});

describe("lineElement", () => {
  const root = document.createElement("article");
  root.innerHTML = '<h1 data-line="0">A</h1><p data-line="2">x</p><ul data-line="12"><li data-line="12">y</li></ul><h2 data-line="20">B</h2>';

  it("finds the element rendered from a source line", () => {
    expect(lineElement(root, 0)?.tagName).toBe("H1");
    expect(lineElement(root, 20)?.tagName).toBe("H2");
  });

  it("prefers the outermost element when several share a line", () => {
    expect(lineElement(root, 12)?.tagName).toBe("UL");
  });

  it("matches the whole line number only", () => {
    expect(lineElement(root, 1)).toBeNull();
    expect(lineElement(root, 200)).toBeNull();
  });

  it("rejects lines that cannot be rendered", () => {
    expect(lineElement(root, 2.5)).toBeNull();
    expect(lineElement(root, -1)).toBeNull();
    expect(lineElement(root, Number.NaN)).toBeNull();
  });
});

describe("scroll positions", () => {
  // The first block starts below the top (padding) and the last one is tall.
  const layout: LineAnchor[] = [
    { line: 0, top: 30 },
    { line: 4, top: 100 },
    { line: 9, top: 300 },
    { line: 9, top: 320 },
    { line: 20, top: 900 },
  ];

  it("round-trips everywhere, including above the first anchor and inside the last block", () => {
    for (const y of [0, 10, 30, 31, 99, 100, 250, 300, 310, 320, 899.5, 900, 4000]) {
      expect(topOfPosition(layout, positionAt(layout, y))).toBe(y);
    }
  });

  it("keeps absolute pixels above the first anchor", () => {
    expect(positionAt(layout, 12)).toEqual({ line: null, offset: 12 });
    expect(positionAt([], 40)).toEqual({ line: null, offset: 40 });
    expect(topOfPosition([], { line: 3, offset: 7 })).toBe(7);
  });

  it("measures from the anchor at or above the position", () => {
    expect(positionAt(layout, 250)).toEqual({ line: 4, offset: 150 });
    expect(positionAt(layout, 4000)).toEqual({ line: 20, offset: 3100 });
    // Anchors sharing a line resolve to the first of them.
    expect(positionAt(layout, 330)).toEqual({ line: 9, offset: 30 });
  });

  it("follows the anchor when the layout above it changes", () => {
    // A diagram between lines 0 and 4 is not drawn yet: everything below is 60px higher.
    const before = layout.map((a) => (a.line >= 4 ? { ...a, top: a.top - 60 } : a));
    const position = positionAt(layout, 650);
    expect(topOfPosition(before, position)).toBe(590);
    expect(topOfPosition(layout, position)).toBe(650);
  });

  it("falls back to the closest anchor above a line that is gone", () => {
    const edited = layout.filter((a) => a.line !== 9);
    expect(topOfPosition(edited, { line: 9, offset: 25 })).toBe(125);
    expect(topOfPosition(edited, { line: -3, offset: 5 })).toBe(35);
  });
});
