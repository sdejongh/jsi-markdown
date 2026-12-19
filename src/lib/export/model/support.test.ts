import { describe, expect, it, vi } from "vitest";
import { BookmarkNames, columnWidths, diagramAlt, imageFallback, normalizeHref } from "./layout";
import { documentMeta, pageSetup } from "./prepare";
import { decodeDataUri, imageSize, resolveResources, sniffMime, svgSize, withExplicitSize } from "./resources";
import { sampleContext } from "./sample";
import { blocksFor, FAKE_DIAGRAM_SVG, fakeRasterizer, PNG_BYTES } from "./test-utils";
import type { Block, Inline } from "./types";
import { attr, cleanXmlText, el, esc } from "./xml";

describe("XML escaping", () => {
  it("escapes markup and strips characters illegal in XML 1.0", () => {
    expect(esc('a<b>&"c"')).toBe('a&lt;b&gt;&amp;"c"');
    expect(attr('x"y\n<z>')).toBe("x&quot;y&#10;&lt;z&gt;");
    expect(cleanXmlText("a\u0000b\u0001c\u000bd\u001fe\ufffe\uffff")).toBe("abcde");
    expect(cleanXmlText("ok\tline\nnext\r")).toBe("ok\tline\nnext\r");
    // Lone surrogates are removed, pairs are kept.
    expect(cleanXmlText("x\ud800y\udc00z😀")).toBe("xyz😀");
    expect(el("w:t", { a: "1", b: undefined, c: false }, "x")).toBe('<w:t a="1">x</w:t>');
    expect(el("w:br")).toBe("<w:br/>");
  });
});

describe("layout helpers", () => {
  it("bookmark names are ASCII, unique, bounded and start with a letter", () => {
    const names = new BookmarkNames(40);
    expect(names.name("introduction")).toBe("introduction");
    expect(names.name("été-2026")).toBe("ete_2026");
    expect(names.name("1-first")).toBe("h_1_first");
    expect(names.name("日本語")).toBe("h");
    const long = names.name("a".repeat(100));
    expect(long.length).toBeLessThanOrEqual(40);
    expect(names.name("ete_2026")).toBe("ete_2026_2");
    expect(names.name("été-2026")).toBe("ete_2026"); // stable
    expect(names.lookup("unknown")).toBeNull();
  });

  it("column widths fill the total and respect the minimum", () => {
    const widths = columnWidths([["a", "a much longer column of text that should get more room"], ["b", "x"]], 2, 9000, 600);
    expect(widths.reduce((a, b) => a + b, 0)).toBe(9000);
    expect(widths[1]).toBeGreaterThan(widths[0]);
    expect(widths[0]).toBeGreaterThanOrEqual(600);
    const many = columnWidths([Array.from({ length: 30 }, () => "x")], 30, 9000, 600);
    expect(many.reduce((a, b) => a + b, 0)).toBe(9000);
  });

  it("fallback texts for images and diagrams", () => {
    expect(imageFallback({ alt: " Logo ", src: "x.png" })).toBe("[Logo]");
    expect(imageFallback({ alt: "", src: "../img/pic.png?v=2#x" })).toBe("[pic.png]");
    expect(imageFallback({ alt: "", src: "C:\\dir\\a.jpg" })).toBe("[a.jpg]");
    expect(diagramAlt("\n  graph TD\n A-->B")).toBe("mermaid: graph TD");
  });

  it("normalises link targets and rejects script schemes", () => {
    expect(normalizeHref("https://e.com/a b?q=<x>")).toBe("https://e.com/a%20b?q=%3Cx%3E");
    expect(normalizeHref("https://e.com/a%20b")).toBe("https://e.com/a%20b");
    expect(normalizeHref("java\nscript:alert(1)")).toBeNull();
    expect(normalizeHref(" javascript:alert(1)")).toBeNull();
    expect(normalizeHref("data:text/html,x")).toBeNull();
    expect(normalizeHref("mailto:a@b.c")).toBe("mailto:a@b.c");
    expect(normalizeHref("https://e.com/%E0%A4%A")).toBe("https://e.com/%E0%A4%25A"); // malformed escape, never throws
    expect(normalizeHref("https://e.com/?next=https%3A%2F%2Fy.com&a=%26")).toBe("https://e.com/?next=https%3A%2F%2Fy.com&a=%26");
    expect(normalizeHref("https://e.com/été 😀")).toBe("https://e.com/%C3%A9t%C3%A9%20%F0%9F%98%80");
    expect(normalizeHref("https://e.com/a|b{c}")).toBe("https://e.com/a%7Cb%7Bc%7D");
    expect(normalizeHref("x\ud800")).toBe("x");
  });
});

describe("page setup and metadata", () => {
  it("maps PDF page options", () => {
    expect(pageSetup(undefined)).toMatchObject({ widthMm: 210, heightMm: 297, landscape: false, marginLeftMm: 25 });
    expect(pageSetup({ pageSize: "Letter" })).toMatchObject({ widthMm: 215.9, heightMm: 279.4 });
    expect(pageSetup({ pageSize: "A4", landscape: true, marginTop: 10 })).toMatchObject({ widthMm: 297, heightMm: 210, marginTopMm: 10 });
    expect(pageSetup({ marginLeft: -5 })).toMatchObject({ marginLeftMm: 25 });
  });

  it("shows a title block only when the front matter has a title", () => {
    expect(documentMeta(sampleContext()).titleBlock).toBe(true);
    expect(documentMeta(sampleContext("# x", { frontMatter: null, title: "x" })).titleBlock).toBe(false);
    expect(documentMeta(sampleContext("# x", { frontMatter: { title: "T", subtitle: "S" } })).subtitle).toBe("S");
  });
});

// Minimal headers.
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x30, 0x00, 0x40, 0x03]);
const GIF = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x0a, 0x00, 0x05, 0x00]);

describe("images", () => {
  it("sniffs formats and reads intrinsic sizes", () => {
    expect(sniffMime(PNG_BYTES)).toBe("image/png");
    expect(imageSize(PNG_BYTES, "image/png")).toEqual({ width: 120, height: 60 });
    expect(sniffMime(JPEG)).toBe("image/jpeg");
    expect(imageSize(JPEG, "image/jpeg")).toEqual({ width: 64, height: 48 });
    expect(sniffMime(GIF)).toBe("image/gif");
    expect(imageSize(GIF, "image/gif")).toEqual({ width: 10, height: 5 });
    expect(sniffMime(new TextEncoder().encode('<?xml version="1.0"?>\n<svg xmlns="x"/>'))).toBe("image/svg+xml");
    expect(sniffMime(new Uint8Array([1, 2, 3]))).toBeNull();
  });

  it("computes SVG sizes and makes them explicit", () => {
    expect(svgSize('<svg viewBox="0 0 168 147" width="100%">')).toEqual({ width: 168, height: 147 });
    expect(svgSize('<svg width="50" height="20">')).toEqual({ width: 50, height: 20 });
    expect(svgSize('<svg width="100" viewBox="0 0 50 25">')).toEqual({ width: 100, height: 50 });
    expect(svgSize("<svg>")).toEqual({ width: 300, height: 150 });
    const out = withExplicitSize('<svg viewBox="0 0 10 10" width="100%" style="max-width:10px"><g/></svg>', 10, 10);
    expect(out).toMatch(/^<svg width="10" height="10" xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox/);
    expect(out).not.toContain("100%");
  });

  it("decodes data URIs", () => {
    expect(decodeDataUri("data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E")).toMatchObject({ mime: "image/svg+xml" });
    expect(new TextDecoder().decode(decodeDataUri("data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E")!.bytes)).toBe("<svg/>");
    expect(Array.from(decodeDataUri(`data:image/png;base64,${btoa("abc")}`)!.bytes)).toEqual([97, 98, 99]);
    expect(decodeDataUri("https://x")).toBeNull();
    expect(decodeDataUri("data:image/png;base64,***")).toBeNull();
  });

  it("resolves images and diagrams, degrading on failure", async () => {
    const blocks: Block[] = await blocksFor("![a](a.png) ![b](b.svg) ![c](c.webp) ![d](missing.png) ![e](a.png)\n\n```mermaid\ngraph TD; A-->B\n```\n");
    const rasterizer = fakeRasterizer();
    const loadImage = vi.fn(async (src: string) => {
      if (src === "a.png") return { bytes: PNG_BYTES, mime: "image/png", width: 0, height: 0 };
      if (src === "b.svg") return { bytes: new TextEncoder().encode('<svg viewBox="0 0 20 10"/>'), mime: "image/svg+xml", width: 0, height: 0 };
      if (src === "c.webp") return { bytes: new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]), mime: "image/webp", width: 30, height: 20 };
      throw new Error("not found");
    });
    await resolveResources(blocks, { loadImage, rasterizer, renderDiagram: async () => FAKE_DIAGRAM_SVG });
    const images = (blocks[0] as Extract<Block, { type: "paragraph" }>).inlines.filter((i) => i.type === "image") as Extract<Inline, { type: "image" }>[];
    expect(images[0].resolved).toMatchObject({ mime: "image/png", width: 120, height: 60 });
    expect(images[1].resolved).toMatchObject({ mime: "image/png", width: 20, height: 10 });
    expect(images[2].resolved).toMatchObject({ mime: "image/png", width: 30, height: 20 });
    expect(images[3].resolved).toBeNull();
    expect(images[4].resolved).toBe(images[0].resolved); // same source loaded once
    expect(loadImage).toHaveBeenCalledTimes(4);
    const diagram = blocks[1] as Extract<Block, { type: "diagram" }>;
    expect(diagram.resolved).toMatchObject({ width: 160, height: 90 });
    expect(rasterizer.calls.some((c) => c.includes('width="160"'))).toBe(true);

    // Without a rasteriser, SVG and diagrams degrade to null (alt text / source).
    const again: Block[] = await blocksFor("![b](b.svg)\n\n```mermaid\ngraph TD; A-->B\n```\n");
    await resolveResources(again, { loadImage, rasterizer: null, renderDiagram: async () => FAKE_DIAGRAM_SVG });
    expect(((again[0] as Extract<Block, { type: "paragraph" }>).inlines[0] as Extract<Inline, { type: "image" }>).resolved).toBeNull();
    expect((again[1] as Extract<Block, { type: "diagram" }>).resolved).toBeNull();

    // A failing diagram renderer degrades too.
    const failing: Block[] = await blocksFor("```mermaid\nnot a diagram\n```\n");
    await resolveResources(failing, { loadImage, rasterizer, renderDiagram: async () => Promise.reject(new Error("parse error")) });
    expect((failing[0] as Extract<Block, { type: "diagram" }>).resolved).toBeNull();
  });
});
