import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { platform } from "../platform";
import { registerDialogHost, type AskOptions } from "./dialogs";
import {
  copyImageNextTo,
  downloadImageNextTo,
  fileNameForPaste,
  fileNameForDownload,
  importDroppedImages,
  importPastedImages,
  isImagePath,
  isInsideDir,
  resolveLinkTarget,
  sanitizeImageFolder,
  uniqueFileName,
} from "./image-import";
import { documents } from "./documents.svelte";
import { settings } from "./settings.svelte";

const bytes = (...values: number[]) => new Uint8Array(values);

/** Answer the next question with `button`, ticking the checkbox when `remember` is set. */
function answer(button: string | null, remember = false): AskOptions[] {
  const asked: AskOptions[] = [];
  registerDialogHost({
    ask: async (options) => {
      asked.push(options);
      if (remember) options.checkbox?.onchange(true);
      return button;
    },
    promptText: async () => null,
    notify: () => {},
  });
  return asked;
}

describe("image paths", () => {
  it("recognises images by extension", () => {
    expect(isImagePath("/a/Photo.PNG")).toBe(true);
    expect(isImagePath("/a/diagram.svg")).toBe(true);
    expect(isImagePath("/a/notes.md")).toBe(false);
  });

  it("keeps the image folder below the document", () => {
    expect(sanitizeImageFolder("assets")).toBe("assets");
    expect(sanitizeImageFolder(" img / shots ")).toBe("img/shots");
    expect(sanitizeImageFolder("../../etc")).toBe("etc");
    expect(sanitizeImageFolder("/abs\\path")).toBe("abs/path");
    expect(sanitizeImageFolder("C:\\Users")).toBe("Users");
    expect(sanitizeImageFolder("..")).toBe("assets");
    expect(sanitizeImageFolder("")).toBe("assets");
  });

  it("tells whether a file is below a folder", () => {
    expect(isInsideDir("/docs", "/docs/a.png")).toBe(true);
    expect(isInsideDir("/docs", "/docs/assets/a.png")).toBe(true);
    expect(isInsideDir("/docs", "/docs-old/a.png")).toBe(false);
    expect(isInsideDir("/docs", "/other/a.png")).toBe(false);
    expect(isInsideDir("C:\\Docs", "c:\\docs\\a.png")).toBe(true);
  });

  it("numbers a name that is already taken", () => {
    expect(uniqueFileName("a.png", new Set())).toBe("a.png");
    expect(uniqueFileName("a.png", new Set(["a.png"]))).toBe("a-2.png");
    expect(uniqueFileName("A.png", new Set(["a.png", "a-2.png"]))).toBe("A-3.png");
  });
});

describe("copyImageNextTo", () => {
  it("copies into the folder, reuses identical files and never overwrites", async () => {
    const host = platform();
    await host.writeBinaryFile("/pictures/cat.png", bytes(1, 2, 3));
    await host.writeTextFile("/copy-test/doc.md", "# doc");

    const first = await copyImageNextTo("/copy-test/doc.md", "/pictures/cat.png", "assets");
    expect(first).toBe("/copy-test/assets/cat.png");
    expect([...(await host.readBinaryFile(first))]).toEqual([1, 2, 3]);

    // Same content again: the existing copy is reused.
    expect(await copyImageNextTo("/copy-test/doc.md", "/pictures/cat.png", "assets")).toBe(first);

    // Another image with the same name: numbered, the first copy is untouched.
    await host.writeBinaryFile("/other/cat.png", bytes(9, 9));
    const second = await copyImageNextTo("/copy-test/doc.md", "/other/cat.png", "assets");
    expect(second).toBe("/copy-test/assets/cat-2.png");
    expect([...(await host.readBinaryFile(first))]).toEqual([1, 2, 3]);
    expect([...(await host.readBinaryFile(second))]).toEqual([9, 9]);
  });
});

describe("importDroppedImages", () => {
  beforeEach(async () => {
    settings.value.editor.imageDrop = "ask";
    settings.value.editor.imageFolder = "assets";
    await platform().writeBinaryFile("/outside/dog.png", bytes(4, 5));
    await platform().writeTextFile("/import-test/doc.md", "# doc");
  });
  afterEach(() => {
    settings.value.editor.imageDrop = "ask";
  });

  it("links without asking for an unsaved document or an image below the document", async () => {
    const asked = answer("copy");
    expect(await importDroppedImages(["/outside/dog.png"], null)).toEqual(["/outside/dog.png"]);
    expect(await importDroppedImages(["/import-test/img/x.png"], "/import-test/doc.md")).toEqual(["/import-test/img/x.png"]);
    expect(asked).toHaveLength(0);
  });

  it("asks once for the whole batch and copies on request", async () => {
    const asked = answer("copy");
    await platform().writeBinaryFile("/outside/bird.png", bytes(6));
    const result = await importDroppedImages(["/outside/dog.png", "/import-test/in.png", "/outside/bird.png"], "/import-test/doc.md");
    expect(asked).toHaveLength(1);
    expect(result).toEqual(["/import-test/assets/dog.png", "/import-test/in.png", "/import-test/assets/bird.png"]);
    expect(settings.value.editor.imageDrop).toBe("ask");
  });

  it("links in place, cancels, and remembers the choice when asked to", async () => {
    answer("link");
    expect(await importDroppedImages(["/outside/dog.png"], "/import-test/doc.md")).toEqual(["/outside/dog.png"]);

    answer("cancel");
    expect(await importDroppedImages(["/outside/dog.png"], "/import-test/doc.md")).toBeNull();
    expect(settings.value.editor.imageDrop).toBe("ask");

    answer("link", true);
    await importDroppedImages(["/outside/dog.png"], "/import-test/doc.md");
    expect(settings.value.editor.imageDrop).toBe("link");
  });

  it("follows the setting without asking", async () => {
    const asked = answer(null);
    settings.value.editor.imageDrop = "copy";
    expect(await importDroppedImages(["/outside/dog.png"], "/import-test/doc.md")).toEqual(["/import-test/assets/dog.png"]);
    expect(asked).toHaveLength(0);
  });

  it("links the original when the copy fails", async () => {
    answer("copy");
    expect(await importDroppedImages(["/missing/ghost.png"], "/import-test/doc.md")).toEqual(["/missing/ghost.png"]);
  });
});

describe("resolveLinkTarget", () => {
  it("classifies destinations", () => {
    expect(resolveLinkTarget("https://example.com/a.png", "/docs/a.md")).toEqual({ kind: "remote", url: "https://example.com/a.png" });
    expect(resolveLinkTarget("assets/my%20cat.png", "/docs/a.md")).toEqual({ kind: "local", path: "/docs/assets/my cat.png", inside: true });
    expect(resolveLinkTarget("../pics/cat.png?v=2", "/docs/a.md")).toEqual({ kind: "local", path: "/pics/cat.png", inside: false });
    expect(resolveLinkTarget("/abs/cat.png", "/docs/a.md")).toEqual({ kind: "local", path: "/abs/cat.png", inside: false });
    expect(resolveLinkTarget("file:///abs/my%20cat.png", null)).toEqual({ kind: "local", path: "/abs/my cat.png", inside: false });
  });

  it("ignores what is not a file or a web address", () => {
    for (const href of ["", "#section", "mailto:a@example.com", "data:image/png;base64,AAAA", "javascript:alert(1)"]) {
      expect(resolveLinkTarget(href, "/docs/a.md")).toBeNull();
    }
    // A relative path cannot be resolved for an unsaved document.
    expect(resolveLinkTarget("img/cat.png", null)).toBeNull();
  });
});

describe("downloading a remote image", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("names the file from the address, or from the content type", () => {
    expect(fileNameForDownload("https://example.com/img/My%20Cat.PNG?size=2", null)).toBe("My Cat.PNG");
    expect(fileNameForDownload("https://example.com/render?id=4", "image/svg+xml; charset=utf-8")).toBe("render.svg");
    expect(fileNameForDownload("https://example.com/", "image/jpeg")).toBe("image.jpg");
    expect(fileNameForDownload("https://example.com/..%2F..%2Fevil.png", null)).toBe("_.._evil.png");
    expect(fileNameForDownload("https://example.com/page.html", "text/html")).toBeNull();
  });

  it("stores the image next to the document", async () => {
    await platform().writeTextFile("/dl-test/doc.md", "# doc");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(new Uint8Array([7, 8, 9]), { status: 200, headers: { "content-type": "image/png" } })),
    );
    const path = await downloadImageNextTo("/dl-test/doc.md", "https://example.com/pics/logo", "assets");
    expect(path).toBe("/dl-test/assets/logo.png");
    expect([...(await platform().readBinaryFile(path))]).toEqual([7, 8, 9]);
  });

  it("refuses errors and what is not an image", async () => {
    await platform().writeTextFile("/dl-test/doc.md", "# doc");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 404 })));
    await expect(downloadImageNextTo("/dl-test/doc.md", "https://example.com/a.png", "assets")).rejects.toThrow("404");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>", { status: 200, headers: { "content-type": "text/html" } })));
    await expect(downloadImageNextTo("/dl-test/doc.md", "https://example.com/page", "assets")).rejects.toThrow();
  });
});

describe("fileNameForPaste", () => {
  const now = new Date(2026, 2, 4, 5, 6, 7);

  it("gives generic names a timestamp", () => {
    expect(fileNameForPaste({ name: "image.png", type: "image/png" }, now)).toBe("image-20260304-050607.png");
    expect(fileNameForPaste({ name: "image", type: "image/jpeg" }, now)).toBe("image-20260304-050607.jpg");
    expect(fileNameForPaste({ name: "", type: "image/webp" }, now)).toBe("image-20260304-050607.webp");
  });

  it("keeps a real name and corrects its extension", () => {
    expect(fileNameForPaste({ name: "cat.png", type: "image/png" }, now)).toBe("cat.png");
    expect(fileNameForPaste({ name: "cat.jpeg", type: "image/jpeg" }, now)).toBe("cat.jpeg");
    expect(fileNameForPaste({ name: "cat.png", type: "image/gif" }, now)).toBe("cat.gif");
    expect(fileNameForPaste({ name: "cat", type: "image/png" }, now)).toBe("cat.png");
  });

  it("keeps the name a plain file name and refuses other types", () => {
    expect(fileNameForPaste({ name: "../a:b.png", type: "image/png" }, now)).toBe("_a_b.png");
    expect(fileNameForPaste({ name: "a.txt", type: "text/plain" }, now)).toBeNull();
  });
});

describe("importPastedImages", () => {
  const png = (name: string, ...values: number[]) => new File([new Uint8Array(values)], name, { type: "image/png" });
  let id: string;

  beforeEach(async () => {
    settings.value.editor.imageFolder = "assets";
    await platform().writeTextFile("/paste-test/doc.md", "# doc");
    id = (await documents.open("/paste-test/doc.md"))!.id;
  });

  it("stores the image under the image folder next to the document", async () => {
    const paths = await importPastedImages([png("shot.png", 1, 2, 3)], id);
    expect(paths).toEqual(["/paste-test/assets/shot.png"]);
    expect([...(await platform().readBinaryFile(paths![0]))]).toEqual([1, 2, 3]);
  });

  it("reuses an identical file and numbers a different one", async () => {
    const first = await importPastedImages([png("dup.png", 5, 5)], id);
    expect(await importPastedImages([png("dup.png", 5, 5)], id)).toEqual(first);
    const second = await importPastedImages([png("dup.png", 6)], id);
    expect(second).toEqual(["/paste-test/assets/dup-2.png"]);
    expect([...(await platform().readBinaryFile(first![0]))]).toEqual([5, 5]);
  });

  it("skips an oversize file", async () => {
    const big = png("big.png", 1);
    Object.defineProperty(big, "size", { value: 51 * 1024 * 1024 });
    expect(await importPastedImages([big], id)).toBeNull();
    expect(await importPastedImages([big, png("ok.png", 2)], id)).toEqual(["/paste-test/assets/ok.png"]);
  });

  it("never writes for an unsaved document that is not saved", async () => {
    const draft = documents.create("draft");
    const asked = answer("cancel");
    expect(await importPastedImages([png("x.png", 1)], draft.id)).toBeNull();
    expect(asked).toHaveLength(1);
  });
});
