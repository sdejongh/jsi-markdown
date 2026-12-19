import { unzipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { exportMarkdown } from "./index";
import { contentUuid } from "./epub";
import { installFakePlatform, PNG_1X1, SAMPLE_MD, stubMermaid, xmlDoc, type FakePlatform } from "./test-utils";
import { mkdirSync, writeFileSync } from "node:fs";

let platform: FakePlatform;
const OUT = "/out/notes.epub";

async function build(markdown: string, options = {}) {
  await exportMarkdown({ markdown, baseDir: "/docs", name: "notes" }, "epub", OUT, options);
  const bytes = platform.files.get(OUT) as Uint8Array;
  const files = unzipSync(bytes);
  const text = (name: string) => new TextDecoder().decode(files[name]);
  return { bytes, files, text, names: Object.keys(files) };
}

const OPF_NS = "http://www.idpf.org/2007/opf";

beforeEach(() => {
  platform = installFakePlatform({ files: { "/docs/pixel.png": PNG_1X1 } });
  stubMermaid();
});
afterEach(() => vi.restoreAllMocks());

describe("EPUB package", () => {
  it("has mimetype first and stored, then the container", async () => {
    const { bytes, names } = await build(SAMPLE_MD);
    expect(names[0]).toBe("mimetype");
    expect(names).toContain("META-INF/container.xml");
    // Local file header of the first entry: compression method (offset 8) is 0 (stored), no extra field.
    const view = new DataView(bytes.buffer, bytes.byteOffset);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    expect(view.getUint16(8, true)).toBe(0);
    expect(view.getUint16(28, true)).toBe(0); // extra field length
    expect(new TextDecoder().decode(bytes.subarray(30, 30 + 8))).toBe("mimetype");
    expect(new TextDecoder().decode(bytes.subarray(38, 38 + 20))).toBe("application/epub+zip");
  });

  it("parses every XML part and lists every file in the manifest (and only those)", async () => {
    const { files, text, names } = await build(SAMPLE_MD);
    const container = xmlDoc(text("META-INF/container.xml"));
    expect(container.querySelector("rootfile")?.getAttribute("full-path")).toBe("OEBPS/content.opf");
    for (const name of names) {
      if (/\.(xhtml|opf|ncx|xml)$/.test(name)) expect(() => xmlDoc(text(name)), name).not.toThrow();
    }
    const opf = xmlDoc(text("OEBPS/content.opf"));
    const items = [...opf.getElementsByTagNameNS(OPF_NS, "item")];
    const hrefs = items.map((i) => `OEBPS/${i.getAttribute("href")}`).sort();
    const packaged = names.filter((n) => n.startsWith("OEBPS/") && n !== "OEBPS/content.opf").sort();
    expect(hrefs).toEqual(packaged);
    // unique ids, and every spine idref exists
    const ids = items.map((i) => i.getAttribute("id"));
    expect(new Set(ids).size).toBe(ids.length);
    for (const ref of opf.getElementsByTagNameNS(OPF_NS, "itemref")) expect(ids).toContain(ref.getAttribute("idref"));
    expect(Object.keys(files).filter((n) => n.endsWith("/"))).toEqual([]);
  });

  it("writes the metadata, a stable identifier and the right item properties", async () => {
    const { text } = await build(SAMPLE_MD);
    const opf = xmlDoc(text("OEBPS/content.opf"));
    const dc = (name: string) => opf.getElementsByTagNameNS("http://purl.org/dc/elements/1.1/", name)[0]?.textContent;
    expect(dc("title")).toBe("Field Notes");
    expect(dc("creator")).toBe("Ada Lovelace");
    expect(dc("language")).toBe("en");
    expect(dc("date")).toBe("2026-03-05");
    expect(dc("identifier")).toMatch(/^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(opf.documentElement.getAttribute("version")).toBe("3.0");
    const modified = [...opf.getElementsByTagNameNS(OPF_NS, "meta")].find((m) => m.getAttribute("property") === "dcterms:modified");
    expect(modified?.textContent).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
    const props = (id: string) => opf.querySelector(`item[id="${id}"]`)?.getAttribute("properties");
    expect(props("nav")).toBe("nav");
    const math = [...opf.getElementsByTagNameNS(OPF_NS, "item")].filter((i) => (i.getAttribute("properties") ?? "").includes("mathml"));
    expect(math).toHaveLength(1);
    expect(text(`OEBPS/${math[0].getAttribute("href")}`)).toContain("<math");
    const same = await build(SAMPLE_MD);
    expect(xmlDoc(same.text("OEBPS/content.opf")).getElementsByTagNameNS("http://purl.org/dc/elements/1.1/", "identifier")[0].textContent).toBe(dc("identifier"));
    expect(contentUuid("a")).not.toBe(contentUuid("b"));
  });

  it("splits at level-1 headings in spine order, with a title page first", async () => {
    const { text } = await build(SAMPLE_MD);
    const opf = xmlDoc(text("OEBPS/content.opf"));
    const spine = [...opf.getElementsByTagNameNS(OPF_NS, "itemref")].map((r) => r.getAttribute("idref"));
    expect(spine).toEqual(["titlepage", "ch1", "ch2"]);
    const href = (id: string) => opf.querySelector(`item[id="${id}"]`)!.getAttribute("href")!;
    expect(xmlDoc(text(`OEBPS/${href("ch1")}`)).querySelector("h1")?.textContent).toBe("Field Notes");
    expect(xmlDoc(text(`OEBPS/${href("ch2")}`)).querySelector("h1")?.textContent).toBe("Second part");
    expect(text(`OEBPS/${href("titlepage")}`)).toContain("Ada Lovelace");
  });

  it("falls back to a single chapter without or with one level-1 heading", async () => {
    for (const md of ["Just text, no heading.\n\n## Section\n\ntext", "# Only one\n\n## Sub\n\ntext"]) {
      const { names } = await build(md);
      expect(names.filter((n) => /text\/chapter-/.test(n))).toHaveLength(1);
      expect(names.some((n) => n.includes("titlepage"))).toBe(false);
    }
  });

  it("builds a nav document matching the outline, and an NCX with the same targets", async () => {
    const { text } = await build(SAMPLE_MD);
    const nav = xmlDoc(text("OEBPS/nav.xhtml"));
    const toc = [...nav.getElementsByTagName("nav")].find((n) => n.getAttributeNS("http://www.idpf.org/2007/ops", "type") === "toc")!;
    const entries = [...toc.getElementsByTagName("a")].map((a) => [a.textContent, a.getAttribute("href")]);
    expect(entries.map((e) => e[0])).toEqual(["Field Notes", "Lists", "Second part"]);
    expect(toc.querySelector("li > ol > li > a")?.textContent).toBe("Lists"); // nested under the first h1
    for (const [, href] of entries) {
      const [file, id] = href!.split("#");
      expect(xmlDoc(text(`OEBPS/${file}`)).getElementById(id) ?? xmlDoc(text(`OEBPS/${file}`)).querySelector(`[id="${id}"]`)).not.toBeNull();
    }
    const ncx = xmlDoc(text("OEBPS/toc.ncx"));
    expect([...ncx.getElementsByTagName("content")].map((c) => c.getAttribute("src"))).toEqual(entries.map((e) => e[1]));
    expect([...ncx.getElementsByTagName("navPoint")].map((p) => p.getAttribute("playOrder"))).toEqual(["1", "2", "3"]);
  });

  it("resolves links across chapters and drops dead ones", async () => {
    const { text, names } = await build(SAMPLE_MD);
    const chapters = names.filter((n) => /text\/chapter-/.test(n));
    const ch1 = xmlDoc(text(chapters[0]));
    const ch2 = xmlDoc(text(chapters[1]));
    expect(ch1.querySelector('a[href$="#second-part"]')?.getAttribute("href")).toBe("chapter-002.xhtml#second-part");
    expect(ch2.querySelector('a[href$="#field-notes"]')?.getAttribute("href")).toBe("chapter-001.xhtml#field-notes");
    // footnote reference (chapter 1) points to the footnotes section living in the last chapter
    const ref = ch1.querySelector("sup.footnote-ref a")!;
    const [file, id] = ref.getAttribute("href")!.split("#");
    expect(file).toBe("chapter-002.xhtml");
    expect(ch2.querySelector(`[id="${id}"]`)).not.toBeNull();
    // links to other local files are not clickable in a book; external links stay
    expect(ch1.querySelector('a[href="./other.md"]')).toBeNull();
    expect(text(chapters[0])).toContain("other file");
    expect(ch1.querySelector('a[href="https://example.com"]')).not.toBeNull();
    // every in-package fragment link resolves
    for (const name of chapters) {
      const doc = xmlDoc(text(name));
      for (const a of doc.querySelectorAll("a[href]")) {
        const href = a.getAttribute("href")!;
        if (/^https?:/.test(href)) continue;
        const [f, frag] = href.split("#");
        const target = f ? xmlDoc(text(`OEBPS/text/${f}`)) : doc;
        expect(target.querySelector(`[id="${frag}"]`), `${name} -> ${href}`).not.toBeNull();
      }
    }
  });

  it("packages images with unique names and correct media types, with alt text for failures", async () => {
    const { names, text } = await build(SAMPLE_MD + "\n![missing](nope.png)\n\n![again](pixel.png)\n");
    const images = names.filter((n) => n.startsWith("OEBPS/images/"));
    expect(new Set(images).size).toBe(images.length);
    expect(images.every((n) => n.endsWith(".png"))).toBe(true);
    expect(images.length).toBe(2); // pixel.png (shared), the inline data URI; the diagram stays SVG in jsdom
    const opf = xmlDoc(text("OEBPS/content.opf"));
    for (const item of opf.getElementsByTagNameNS(OPF_NS, "item")) {
      if (item.getAttribute("href")!.startsWith("images/")) expect(item.getAttribute("media-type")).toBe("image/png");
    }
    const chapter = text(names.find((n) => /text\/chapter-002/.test(n))!);
    expect(chapter).toContain('class="image-missing"');
    expect(chapter).not.toMatch(/src="(?!\.\.\/images\/)[^"]*\.png"/);
  });

  it("keeps Mermaid diagrams as inline SVG (flagged) when they cannot be rasterised", async () => {
    const { text, names } = await build(SAMPLE_MD);
    const opf = xmlDoc(text("OEBPS/content.opf"));
    const flagged = [...opf.getElementsByTagNameNS(OPF_NS, "item")].filter((i) => (i.getAttribute("properties") ?? "").split(" ").includes("svg"));
    const withDiagram = flagged.filter((i) => text(`OEBPS/${i.getAttribute("href")}`).includes("A to B"));
    expect(withDiagram).toHaveLength(1);
    expect(flagged.map((i) => i.getAttribute("href")).join()).toContain("chapter-002");
    expect(names.some((n) => n.includes("diagram"))).toBe(false);
  });

  it("produces well-formed XHTML: no data-* leftovers, no inputs, no scripts, math as MathML only", async () => {
    const { text, names } = await build(SAMPLE_MD);
    for (const name of names.filter((n) => /text\/chapter-/.test(n))) {
      const body = text(name);
      expect(body.replace(/ data-scheme="[a-z]+"/, "")).not.toMatch(/\sdata-[a-z-]+=/);
      expect(body).not.toMatch(/<input|<script/i);
      expect(body).not.toContain("katex-html");
      expect(body).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?>\n<!DOCTYPE html>\n<html xmlns="http:\/\/www.w3.org\/1999\/xhtml"/);
    }
    const ch1 = text(names.find((n) => /chapter-001/.test(n))!);
    expect(ch1).toContain("\u2610");
    expect(ch1).toContain('epub:type="noteref"');
    expect(ch1).not.toContain("ns1:");
  });

  it("styles for e-readers: theme CSS plus overrides, page background only for dark-only themes", async () => {
    const light = await build("# T", { theme: "github" });
    const css = light.text("OEBPS/styles/style.css");
    expect(css).toContain("--md-bg");
    expect(css).toContain("max-width:none");
    expect(css).not.toMatch(/html,body\{[^}]*background:#/);
    const dark = await build("# T", { theme: "dracula" });
    expect(dark.text("OEBPS/styles/style.css")).toMatch(/html,body\{[^}]*background:#282a36/);
  });

  it("is not generated into node's file system unless asked (optional artefact dump)", async () => {
    const dir = process.env.JSI_EXPORT_OUT;
    if (!dir) return;
    mkdirSync(dir, { recursive: true });
    const { bytes } = await build(SAMPLE_MD);
    writeFileSync(`${dir}/sample.epub`, bytes);
    await exportMarkdown({ markdown: SAMPLE_MD, baseDir: "/docs", name: "notes" }, "html", "/out/sample.html", {});
    writeFileSync(`${dir}/sample.html`, platform.files.get("/out/sample.html") as string);
    await exportMarkdown({ markdown: SAMPLE_MD, baseDir: "/docs", name: "notes" }, "html", "/out/sample-dark.html", { theme: "dracula" });
    writeFileSync(`${dir}/sample-dark.html`, platform.files.get("/out/sample-dark.html") as string);
  });
});
