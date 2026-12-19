import { afterEach, describe, expect, it } from "vitest";
import { undo } from "@codemirror/commands";
import { documents } from "../core/documents.svelte";
import { editorBridge } from "../core/editor-bridge";
import { editor, minimalDiff } from "./controller";

afterEach(async () => {
  editor.detach();
  await documents.closeAll().catch(() => {});
  for (const doc of [...documents.list]) await documents.close(doc.id, { force: true });
});

describe("minimalDiff", () => {
  it("trims the common prefix and suffix", () => {
    expect(minimalDiff("abc", "abc")).toBeNull();
    expect(minimalDiff("hello world", "hello brave world")).toEqual({ from: 6, to: 6, insert: "brave " });
    expect(minimalDiff("aaa", "aa")).toEqual({ from: 2, to: 3, insert: "" });
    expect(minimalDiff("", "x")).toEqual({ from: 0, to: 0, insert: "x" });
  });

  it("never splits surrogate pairs", () => {
    const edit = minimalDiff("a😀b", "a😃b")!;
    expect(edit).toEqual({ from: 1, to: 3, insert: "😃" });
  });
});

describe("editor bridge (headless)", () => {
  it("is registered", () => {
    expect(editorBridge()).toBe(editor.bridge);
  });

  it("reads nothing before a state exists, then owns the text", () => {
    const doc = documents.create("one\ntwo");
    const bridge = editorBridge()!;
    expect(bridge.read(doc.id)).toBeUndefined();
    expect(documents.getText(doc.id)).toBe("one\ntwo");
    bridge.write(doc.id, "one\n2\ntwo");
    expect(bridge.read(doc.id)).toBe("one\n2\ntwo");
    expect(documents.getText(doc.id)).toBe("one\n2\ntwo");
    expect(documents.byId(doc.id)!.dirty).toBe(true);
    // documents.setText goes through the bridge once the editor owns the text.
    documents.setText(doc.id, "replaced\r\n");
    expect(bridge.read(doc.id)).toBe("replaced\n");
  });

  it("writes as one minimal change that keeps the selection", () => {
    const doc = documents.create("alpha beta gamma");
    const bridge = editorBridge()!;
    bridge.setSelection(11, 16, doc.id); // "gamma"
    const version = documents.byId(doc.id)!.version;
    bridge.write(doc.id, "ALPHA beta gamma");
    expect(documents.byId(doc.id)!.version).toBe(version + 1);
    expect(bridge.getSelection(doc.id)).toMatchObject({ from: 11, to: 16, text: "gamma" });
    // Writing the same text is a no-op.
    bridge.write(doc.id, "ALPHA beta gamma");
    expect(documents.byId(doc.id)!.version).toBe(version + 1);
  });

  it("applies several edits atomically and validates them", () => {
    const doc = documents.create("0123456789");
    const bridge = editorBridge()!;
    bridge.applyEdits(doc.id, [
      { from: 8, to: 10, insert: "XY" },
      { from: 0, to: 1, insert: "<" },
      { from: 4, to: 4, insert: "|" },
    ]);
    expect(bridge.read(doc.id)).toBe("<123|4567XY");
    expect(() => bridge.applyEdits(doc.id, [{ from: 0, to: 99, insert: "" }])).toThrow(RangeError);
    expect(() =>
      bridge.applyEdits(doc.id, [
        { from: 0, to: 3, insert: "" },
        { from: 2, to: 4, insert: "" },
      ]),
    ).toThrow(RangeError);
    expect(bridge.read(doc.id)).toBe("<123|4567XY");
  });

  it("reports selections with 1-based line and column", () => {
    const doc = documents.create("ab\ncdé\nf");
    const bridge = editorBridge()!;
    bridge.setSelection(3, 6, doc.id);
    expect(bridge.getSelection(doc.id)).toEqual({ from: 3, to: 6, text: "cdé", line: 2, column: 4 });
    bridge.setSelection(100, undefined, doc.id);
    expect(bridge.getSelection(doc.id)).toMatchObject({ from: 8, to: 8, line: 3, column: 2 });
  });

  it("forgets disposed documents", async () => {
    const doc = documents.create("x");
    editorBridge()!.write(doc.id, "y");
    await documents.close(doc.id, { force: true });
    expect(editorBridge()!.read(doc.id)).toBeUndefined();
  });
});

describe("editor view", () => {
  it("swaps states per document and keeps undo history", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const a = documents.create("first");
    const b = documents.create("second");
    documents.setActive(a.id);
    editor.activate(a.id);
    const view = editor.attach(host);
    expect(view.state.doc.toString()).toBe("first");

    editor.bridge.insertText("!");
    expect(editor.bridge.read(a.id)).toBe("!first");
    expect(editor.bridge.getCursorInfo()).toMatchObject({ line: 1, column: 2, offset: 1, selections: 1 });

    editor.activate(b.id);
    expect(view.state.doc.toString()).toBe("second");
    // Writing to the inactive document does not touch the view.
    editor.bridge.write(a.id, "!first!");
    expect(view.state.doc.toString()).toBe("second");

    editor.activate(a.id);
    expect(view.state.doc.toString()).toBe("!first!");
    expect(undo(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("!first");
    expect(undo(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("first");

    editor.activate(null);
    expect(view.state.doc.toString()).toBe("");
    expect(editor.activeView()).toBeNull();
    host.remove();
  });
});
