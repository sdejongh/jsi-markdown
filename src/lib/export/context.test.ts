import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { settings } from "../core/settings.svelte";
import { setLocale } from "../i18n/index.svelte";
import { buildContext, resolveTheme } from "./context";
import { measureImage, sniffMime } from "./images";
import { installFakePlatform, PNG_1X1, PNG_1X1_DATA_URI } from "./test-utils";

const src = (markdown: string, baseDir: string | null = null) => ({ markdown, baseDir, name: "notes" });

describe("title, metadata and language", () => {
  beforeEach(() => setLocale("en"));

  it("prefers the option, then the front matter, then the first h1, then the file name", async () => {
    const md = "---\ntitle: From FM\n---\n\n# From H1\n";
    expect((await buildContext(src(md), { title: "From option" })).title).toBe("From option");
    expect((await buildContext(src(md))).title).toBe("From FM");
    expect((await buildContext(src("# From H1\n\ntext"))).title).toBe("From H1");
    expect((await buildContext(src("## only h2\n"))).title).toBe("notes");
    expect((await buildContext({ markdown: "", baseDir: null, name: "" })).title).toBe("Untitled");
  });

  it("reads author, date and lang from the front matter", async () => {
    const ctx = await buildContext(src("---\nauthor: Ada\ndate: 2026-03-05\nlang: fr-CA\n---\n# T\n"));
    expect(ctx.author).toBe("Ada");
    expect(ctx.date).toBe("2026-03-05");
    expect(ctx.lang).toBe("fr-CA");
    expect(ctx.frontMatter).toMatchObject({ author: "Ada" });
  });

  it("joins several authors and falls back to the UI locale for a bad lang", async () => {
    setLocale("fr");
    const ctx = await buildContext(src("---\nauthors: [Ada, {name: Grace}]\nlang: not a tag!\n---\n# T\n"));
    expect(ctx.author).toBe("Ada, Grace");
    expect(ctx.lang).toBe("fr");
    const none = await buildContext(src("# T"));
    expect(none.author).toBeNull();
    expect(none.frontMatter).toBeNull();
  });

  it("normalises line endings", async () => {
    expect((await buildContext(src("a\r\nb\rc"))).markdown).toBe("a\nb\nc");
  });
});

describe("theme and scheme", () => {
  const saved = { preview: "" as string, export: null as string | null };
  beforeEach(() => {
    saved.preview = settings.value.preview.theme;
    saved.export = settings.value.export.theme;
  });
  afterEach(() => {
    settings.value.preview.theme = saved.preview;
    settings.value.export.theme = saved.export;
  });

  it("follows option, then export theme, then preview theme", () => {
    settings.value.preview.theme = "book";
    settings.value.export.theme = null;
    expect(resolveTheme({}).themeId).toBe("book");
    settings.value.export.theme = "clean";
    expect(resolveTheme({}).themeId).toBe("clean");
    expect(resolveTheme({ theme: "nord" }).themeId).toBe("nord");
  });

  it("keeps light-only and dark-only schemes, renders auto themes light, and falls back on unknown ids", () => {
    expect(resolveTheme({ theme: "academic" }).scheme).toBe("light");
    expect(resolveTheme({ theme: "dracula" }).scheme).toBe("dark");
    expect(resolveTheme({ theme: "github" }).scheme).toBe("light");
    expect(resolveTheme({ theme: "nope" })).toEqual({ themeId: "github", scheme: "light" });
  });
});

describe("loadImage", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("loads relative and absolute local paths", async () => {
    installFakePlatform({ files: { "/docs/img/a.png": PNG_1X1, "/other/b.png": PNG_1X1 } });
    const ctx = await buildContext(src("x", "/docs"));
    const rel = await ctx.loadImage("img/a.png");
    expect(rel).toMatchObject({ mime: "image/png", width: 1, height: 1 });
    expect(await ctx.loadImage("./img/../img/a.png?v=2#x")).toMatchObject({ mime: "image/png" });
    expect(await ctx.loadImage("/other/b.png")).toMatchObject({ mime: "image/png" });
    expect(await ctx.loadImage("file:///other/b.png")).toMatchObject({ mime: "image/png" });
  });

  it("decodes percent-encoded names and returns null for missing files, unsaved documents and bad schemes", async () => {
    installFakePlatform({ files: { "/docs/my pic.png": PNG_1X1 } });
    const ctx = await buildContext(src("x", "/docs"));
    expect(await ctx.loadImage("my%20pic.png")).not.toBeNull();
    expect(await ctx.loadImage("missing.png")).toBeNull();
    expect(await ctx.loadImage("javascript:alert(1)")).toBeNull();
    const unsaved = await buildContext(src("x", null));
    expect(await unsaved.loadImage("my pic.png")).toBeNull();
  });

  it("decodes data URIs (base64 and svg text)", async () => {
    installFakePlatform();
    const ctx = await buildContext(src("x"));
    expect(await ctx.loadImage(PNG_1X1_DATA_URI)).toMatchObject({ mime: "image/png" });
    const svg = await ctx.loadImage("data:image/svg+xml;utf8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2220%22%20height%3D%2210%22%2F%3E");
    expect(svg).toMatchObject({ mime: "image/svg+xml", width: 20, height: 10 });
    expect(await ctx.loadImage("data:image/png;base64,@@@")).toBeNull();
  });

  it("fetches http(s) images with a timeout and never throws", async () => {
    installFakePlatform();
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes("ok")) return new Response(PNG_1X1, { status: 200, headers: { "content-type": "application/octet-stream" } });
      if (url.includes("hang")) return new Promise(() => {});
      return new Response("nope", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const ctx = await buildContext(src("x"));
    expect(await ctx.loadImage("https://example.com/ok.png")).toMatchObject({ mime: "image/png" });
    expect(await ctx.loadImage("https://example.com/missing.png")).toBeNull();
    fetchMock.mockImplementationOnce(async () => {
      throw new Error("network down");
    });
    expect(await ctx.loadImage("https://example.com/boom.png")).toBeNull();
  });

  it("aborts a hanging download after the timeout", async () => {
    installFakePlatform();
    vi.useFakeTimers();
    try {
      vi.stubGlobal(
        "fetch",
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => init.signal?.addEventListener("abort", () => reject(new Error("aborted")))),
      );
      const ctx = await buildContext(src("x"));
      const pending = ctx.loadImage("https://example.com/hang.png");
      await vi.advanceTimersByTimeAsync(11_000);
      expect(await pending).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("caches per export (one read per source, failures included)", async () => {
    const platform = installFakePlatform({ files: { "/d/a.png": PNG_1X1 } });
    const read = vi.spyOn(platform, "readBinaryFile");
    const ctx = await buildContext(src("x", "/d"));
    await Promise.all([ctx.loadImage("a.png"), ctx.loadImage("a.png"), ctx.loadImage("nope.png"), ctx.loadImage("nope.png")]);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("rejects files that are not images", async () => {
    installFakePlatform({ files: { "/d/notes.png": "just text" } });
    const ctx = await buildContext(src("x", "/d"));
    expect(await ctx.loadImage("notes.png")).toBeNull();
  });
});

describe("mime sniffing and measuring", () => {
  const bytes = (...values: number[]) => Uint8Array.from(values);

  it("detects formats from magic bytes regardless of the name", () => {
    expect(sniffMime(PNG_1X1)).toBe("image/png");
    expect(sniffMime(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("image/jpeg");
    expect(sniffMime(new TextEncoder().encode("GIF89a"))).toBe("image/gif");
    expect(sniffMime(new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 "))).toBe("image/webp");
    expect(sniffMime(new TextEncoder().encode('<?xml version="1.0"?><!-- c --><svg viewBox="0 0 1 1"/>'))).toBe("image/svg+xml");
    expect(sniffMime(new TextEncoder().encode("hello"))).toBeNull();
  });

  it("measures PNG, GIF, SVG (viewBox, units) and JPEG", () => {
    expect(measureImage(PNG_1X1, "image/png")).toEqual({ width: 1, height: 1 });
    const gif = new Uint8Array(13);
    gif.set(new TextEncoder().encode("GIF89a"));
    gif.set([30, 0, 20, 0], 6);
    expect(measureImage(gif, "image/gif")).toEqual({ width: 30, height: 20 });
    const svg = (s: string) => new TextEncoder().encode(s);
    expect(measureImage(svg('<svg viewBox="0 0 200 100"/>'), "image/svg+xml")).toEqual({ width: 200, height: 100 });
    expect(measureImage(svg('<svg width="2in" height="1in"/>'), "image/svg+xml")).toEqual({ width: 192, height: 96 });
    expect(measureImage(svg('<svg width="100" viewBox="0 0 200 100"/>'), "image/svg+xml")).toEqual({ width: 100, height: 50 });
    // SOI, APP0 (length 4), SOF0 with 40x30
    const jpeg = bytes(0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0, 30, 0, 40, 1, 1, 0x11, 0);
    expect(measureImage(jpeg, "image/jpeg")).toEqual({ width: 40, height: 30 });
  });
});
