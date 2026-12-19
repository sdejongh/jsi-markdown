import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { platform } from "../platform";
import { registerDialogHost, type AskOptions } from "./dialogs";
import {
  copyImageNextTo,
  importDroppedImages,
  isImagePath,
  isInsideDir,
  sanitizeImageFolder,
  uniqueFileName,
} from "./image-import";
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
