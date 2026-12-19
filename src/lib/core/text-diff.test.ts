import { describe, expect, it } from "vitest";
import { diffLines, type TextDiff } from "./text-diff";

/** Compact form: one string per hunk line, e.g. "-2:old", "+2:new", " 3:same". */
const show = (diff: TextDiff) =>
  diff.hunks.map((hunk) => hunk.map((l) => (l.kind === "add" ? `+${l.newLine}` : l.kind === "del" ? `-${l.oldLine}` : ` ${l.oldLine}`) + `:${l.text}`));

/** Rebuild both texts from a diff that has enough context to cover them entirely. */
const rebuild = (diff: TextDiff) => {
  const lines = diff.hunks.flat();
  return {
    before: lines.filter((l) => l.kind !== "add").map((l) => l.text).join("\n"),
    after: lines.filter((l) => l.kind !== "del").map((l) => l.text).join("\n"),
  };
};

describe("diffLines", () => {
  it("returns no hunk for identical texts", () => {
    expect(diffLines("a\nb\n", "a\nb\n")).toEqual({ hunks: [], added: 0, removed: 0, truncated: false });
    expect(diffLines("", "").hunks).toEqual([]);
  });

  it("reports a changed line with its context", () => {
    const diff = diffLines("one\ntwo\nthree\nfour\nfive", "one\ntwo\nTHREE\nfour\nfive", { context: 1 });
    expect(show(diff)).toEqual([[" 2:two", "-3:three", "+3:THREE", " 4:four"]]);
    expect(diff).toMatchObject({ added: 1, removed: 1, truncated: false });
  });

  it("numbers lines on both sides after an insertion", () => {
    const diff = diffLines("a\nb\nc", "a\nx\ny\nb\nc", { context: 1 });
    expect(show(diff)).toEqual([[" 1:a", "+2:x", "+3:y", " 2:b"]]);
    expect(diff.hunks[0][3]).toMatchObject({ oldLine: 2, newLine: 4 });
  });

  it("handles additions and removals at both ends", () => {
    expect(show(diffLines("a\nb", "b\nc", { context: 0 }))).toEqual([["-1:a"], ["+2:c"]]);
    expect(show(diffLines("", "a\nb"))).toEqual([["+1:a", "+2:b"]]);
    expect(show(diffLines("a\nb", ""))).toEqual([["-1:a", "-2:b"]]);
  });

  it("splits distant changes into separate hunks and merges close ones", () => {
    const before = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`);
    const after = [...before];
    after[1] = "changed 2";
    after[4] = "changed 5";
    after[25] = "changed 26";
    const diff = diffLines(before.join("\n"), after.join("\n"), { context: 2 });
    expect(diff.hunks).toHaveLength(2);
    expect(diff.hunks[0][0]).toMatchObject({ kind: "same", oldLine: 1 });
    expect(diff.hunks[0].at(-1)).toMatchObject({ kind: "same", oldLine: 7 });
    expect(diff.hunks[1][0]).toMatchObject({ kind: "same", oldLine: 24 });
    expect(diff).toMatchObject({ added: 3, removed: 3 });
  });

  it("is consistent: the hunks rebuild both texts", () => {
    const before = "# Title\n\nFirst paragraph.\n\n- item 1\n- item 2\n\nLast line.";
    const after = "# New title\n\nFirst paragraph.\nAn extra line.\n\n- item 2\n- item 3\n\nLast line.\n";
    expect(rebuild(diffLines(before, after, { context: 100 }))).toEqual({ before, after });
  });

  it("keeps two distant edits of a long document as two small hunks", () => {
    const before = Array.from({ length: 3500 }, (_, i) => `line ${i + 1}`);
    const after = [...before];
    after[10] = "first edit";
    after[3400] = "second edit";
    const started = performance.now();
    const diff = diffLines(before.join("\n"), after.join("\n"));
    expect(diff).toMatchObject({ added: 2, removed: 2, truncated: false });
    expect(diff.hunks.map((hunk) => hunk.length)).toEqual([8, 8]);
    expect(performance.now() - started).toBeLessThan(2000);
  });

  it("stops at maxLines and says so", () => {
    const after = Array.from({ length: 50 }, (_, i) => `new ${i}`).join("\n");
    const diff = diffLines("", after, { maxLines: 10 });
    expect(diff.hunks.flat()).toHaveLength(10);
    expect(diff).toMatchObject({ added: 50, truncated: true });
  });

  it("falls back to a coarse diff for very large changed regions", () => {
    const before = Array.from({ length: 4100 }, (_, i) => `a${i}`).join("\n");
    const after = Array.from({ length: 4100 }, (_, i) => `b${i}`).join("\n");
    const diff = diffLines(before, after, { maxLines: 5000 });
    expect(diff).toMatchObject({ added: 4100, removed: 4100 });
    expect(diff.hunks[0][0]).toMatchObject({ kind: "del", oldLine: 1 });
  });
});
