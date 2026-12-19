import { describe, expect, it } from "vitest";
import { lineAt, topOfLine, type LineAnchor } from "./scroll-map";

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
