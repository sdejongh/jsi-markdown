import { describe, expect, it } from "vitest";
import { pastedImageFiles, type ClipboardLike } from "./image-paste";

const file = (name: string, type: string) => new File([new Uint8Array([1])], name, { type });

function clipboard(parts: { text?: string; files?: File[]; items?: File[] }): ClipboardLike {
  return {
    getData: (format) => (format === "text/plain" ? (parts.text ?? "") : ""),
    files: parts.files ?? [],
    items: (parts.items ?? []).map((f) => ({ kind: "file", type: f.type, getAsFile: () => f })),
  };
}

describe("pastedImageFiles", () => {
  it("returns the images of an image-only clipboard", () => {
    const png = file("image.png", "image/png");
    expect(pastedImageFiles(clipboard({ files: [png] }))).toEqual([png]);
  });

  it("lets text win over an image rendition", () => {
    expect(pastedImageFiles(clipboard({ text: "A1\tB1", files: [file("image.png", "image/png")] }))).toEqual([]);
  });

  it("ignores blank text", () => {
    expect(pastedImageFiles(clipboard({ text: "  \n", files: [file("a.png", "image/png")] }))).toHaveLength(1);
  });

  it("returns nothing for text only or non-image files", () => {
    expect(pastedImageFiles(clipboard({ text: "hello" }))).toEqual([]);
    expect(pastedImageFiles(clipboard({ files: [file("a.pdf", "application/pdf")] }))).toEqual([]);
    expect(pastedImageFiles(null)).toEqual([]);
  });

  it("falls back to the clipboard items", () => {
    const jpg = file("a.jpg", "image/jpeg");
    expect(pastedImageFiles(clipboard({ items: [jpg, file("a.txt", "text/plain")] }))).toEqual([jpg]);
  });
});
