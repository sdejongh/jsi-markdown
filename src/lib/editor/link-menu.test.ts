import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { editor } from "./controller";
import { buildExtensions, defaultEditorConfig } from "./extensions";
import { canCopyLocally, imageOnLine, linkAt, removalChange } from "./link-menu";

function stateOf(doc: string): EditorState {
  return EditorState.create({ doc, extensions: buildExtensions(editor.slots, defaultEditorConfig, { live: {}, extra: [] }) });
}

/** The link found at the first occurrence of `needle`. */
function at(state: EditorState, needle: string) {
  return linkAt(state, state.doc.toString().indexOf(needle) + 1);
}

function afterRemoval(doc: string, needle: string): string {
  const state = stateOf(doc);
  const link = at(state, needle);
  if (!link) throw new Error(`no link at ${needle}`);
  return state.update({ changes: removalChange(state, link) }).state.doc.toString();
}

describe("linkAt", () => {
  const state = stateOf('Text ![a cat](img/cat.png "Title") and [site](https://example.com) and [ref][id].\n\n![wide](<my pics/a b.png>)\n');

  it("finds an image and its destination", () => {
    const link = at(state, "a cat");
    expect(link).toMatchObject({ kind: "image", href: "img/cat.png" });
    expect(state.sliceDoc(link!.from, link!.to)).toBe('![a cat](img/cat.png "Title")');
    expect(state.sliceDoc(link!.textFrom, link!.textTo)).toBe("a cat");
    expect(state.sliceDoc(link!.urlFrom, link!.urlTo)).toBe("img/cat.png");
  });

  it("finds a link from anywhere inside it, edges included", () => {
    for (const needle of ["[site]", "site", "https://example.com"]) {
      expect(at(state, needle)).toMatchObject({ kind: "link", href: "https://example.com" });
    }
    const end = state.doc.toString().indexOf("(https://example.com)") + "(https://example.com)".length;
    expect(linkAt(state, end)).toMatchObject({ kind: "link" });
  });

  it("strips the angle brackets around a destination", () => {
    expect(at(state, "wide")).toMatchObject({ kind: "image", href: "my pics/a b.png" });
  });

  it("ignores plain text and reference-style links", () => {
    expect(linkAt(state, 1)).toBeNull();
    expect(at(state, "ref")).toBeNull();
  });

  it("returns the image of an image wrapped in a link", () => {
    const nested = stateOf("[![logo](logo.png)](https://example.com)");
    expect(at(nested, "logo")).toMatchObject({ kind: "image", href: "logo.png" });
  });
});

describe("removalChange", () => {
  it("keeps the text of a link", () => {
    expect(afterRemoval("See [the site](https://example.com) now.", "the site")).toBe("See the site now.");
  });

  it("removes an inline image and leaves the rest of the line", () => {
    expect(afterRemoval("Before ![x](a.png) after.", "x")).toBe("Before  after.");
  });

  it("removes the whole line of an image that stands alone", () => {
    expect(afterRemoval("One\n\n![x](a.png)\n\nTwo\n", "x")).toBe("One\n\nTwo\n");
    expect(afterRemoval("One\n![x](a.png)\nTwo\n", "x")).toBe("One\nTwo\n");
    expect(afterRemoval("![x](a.png)\n\nTwo\n", "x")).toBe("Two\n");
    expect(afterRemoval("One\n\n![x](a.png)\n", "x")).toBe("One\n\n");
    expect(afterRemoval("One\n![x](a.png)", "x")).toBe("One");
    expect(afterRemoval("![x](a.png)", "x")).toBe("");
  });
});

describe("canCopyLocally", () => {
  const image = { kind: "image" } as Parameters<typeof canCopyLocally>[0];
  const link = { kind: "link" } as Parameters<typeof canCopyLocally>[0];

  it("offers the copy for files outside the document folder and for remote images", () => {
    expect(canCopyLocally(image, { kind: "local", path: "/pics/a.png", inside: false })).toBe(true);
    expect(canCopyLocally(image, { kind: "remote", url: "https://example.com/a.png" })).toBe(true);
    expect(canCopyLocally(link, { kind: "local", path: "/pics/photo.jpg", inside: false })).toBe(true);
  });

  it("does not offer it when there is nothing to copy", () => {
    expect(canCopyLocally(image, { kind: "local", path: "/doc/assets/a.png", inside: true })).toBe(false);
    expect(canCopyLocally(image, null)).toBe(false);
    expect(canCopyLocally(link, { kind: "remote", url: "https://example.com" })).toBe(false);
    expect(canCopyLocally(link, { kind: "local", path: "/other/notes.md", inside: false })).toBe(false);
    // Only image files are copied, whatever the syntax claims.
    expect(canCopyLocally(image, { kind: "local", path: "/home/me/.ssh/id_rsa", inside: false })).toBe(false);
    expect(canCopyLocally(link, { kind: "local", path: "/docs/report.pdf", inside: false })).toBe(false);
  });
});

describe("imageOnLine", () => {
  const doc = "Text\n\nSee ![one](a.png) and ![two](b.png) here.\n\nNo image here.\n";

  it("returns the image the caret is in", () => {
    const caret = doc.indexOf("a.png");
    const state = EditorState.create({
      doc,
      selection: { anchor: caret },
      extensions: buildExtensions(editor.slots, defaultEditorConfig, { live: {}, extra: [] }),
    });
    expect(imageOnLine(state, state.doc.lineAt(caret).to)).toMatchObject({ kind: "image", href: "a.png" });
  });

  it("falls back to the last image of the line, and to null without one", () => {
    const state = stateOf(doc);
    expect(imageOnLine(state, state.doc.lineAt(doc.indexOf("a.png")).to)).toMatchObject({ href: "b.png" });
    expect(imageOnLine(state, doc.indexOf("No image"))).toBeNull();
  });
});
