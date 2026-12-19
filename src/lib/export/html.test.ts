import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { settings } from "../core/settings.svelte";
import { exportMarkdown } from "./index";
import { usedFontFaces } from "./fonts";
import { relativeUrl } from "./html";
import { installFakePlatform, PNG_1X1, SAMPLE_MD, stubFontFetch, stubMermaid, type FakePlatform } from "./test-utils";

let platform: FakePlatform;
const source = (markdown: string, baseDir: string | null = "/docs") => ({ markdown, baseDir, name: "notes" });

async function exportHtml(markdown: string, options = {}, out = "/out/notes.html"): Promise<{ text: string; dom: Document }> {
  await exportMarkdown(source(markdown), "html", out, options);
  const text = platform.files.get(out) as string;
  return { text, dom: new DOMParser().parseFromString(text, "text/html") };
}

beforeEach(() => {
  platform = installFakePlatform({ files: { "/docs/pixel.png": PNG_1X1, "/docs/img/deep.png": PNG_1X1 } });
  stubMermaid();
  stubFontFetch();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  settings.value.preview.customCss = "";
});

describe("HTML export", () => {
  it("is a complete, script-free, self-contained document", async () => {
    const { text, dom } = await exportHtml(SAMPLE_MD);
    expect(text.startsWith("<!doctype html>")).toBe(true);
    expect(dom.documentElement.lang).toBe("en");
    expect(dom.querySelector("meta[charset]")).not.toBeNull();
    expect(dom.querySelector("meta[name=viewport]")).not.toBeNull();
    expect(dom.title).toBe("Field Notes");
    expect(dom.querySelector("meta[name=author]")?.getAttribute("content")).toBe("Ada Lovelace");
    expect(dom.querySelector("meta[name=date]")?.getAttribute("content")).toBe("2026-03-05");
    expect(dom.querySelector("meta[name=generator]")?.getAttribute("content")).toBe("JSI Markdown 0.0.0-test");
    expect(dom.querySelectorAll("script")).toHaveLength(0);
    expect(text).not.toMatch(/<script/i);
    expect(text).not.toMatch(/<link\b/i);
    expect(text).not.toMatch(/\son[a-z]+=/i);
    const article = dom.querySelector("article.markdown-body");
    expect(article?.getAttribute("data-scheme")).toBe("light");
    expect(article?.querySelector("h1")?.textContent).toBe("Field Notes");
  });

  it("embeds the theme CSS, the base CSS and the user's custom CSS, and paints the page background", async () => {
    settings.value.preview.customCss = ".markdown-body h1 { color: hotpink; }";
    const { text } = await exportHtml("# Hi", { theme: "dracula" });
    expect(text).toContain("--md-bg"); // theme / base palette
    expect(text).toContain(".markdown-body .mermaid-diagram"); // getBaseCss structural rules
    expect(text).toContain("hotpink");
    expect(text).toContain("html{background:#282a36}body{margin:0;background:#282a36}");
    expect(text).toContain('data-scheme="dark"');
    expect(text).toContain('content="dark"');
  });

  it("cannot be broken out of by hostile CSS or titles", async () => {
    settings.value.preview.customCss = "</style><script>alert(1)</script>";
    const { text } = await exportHtml("# <b>x</b>", { title: '</title><script>alert(2)</script>' });
    expect(text).not.toMatch(/<script/i);
    expect(text).toContain("&lt;/title&gt;");
  });

  it("embeds local, data and remote images as data URIs when embedImages is on", async () => {
    vi.stubGlobal("fetch", async () => new Response(PNG_1X1));
    const { dom, text } = await exportHtml("![a](pixel.png)\n\n![b](img/deep.png)\n\n![c](https://example.com/c.png)\n", {
      embedImages: true,
    });
    const srcs = [...dom.querySelectorAll("img")].map((i) => i.getAttribute("src")!);
    expect(srcs).toHaveLength(3);
    for (const s of srcs) expect(s).toMatch(/^data:image\/png;base64,/);
    expect(text).not.toMatch(/https?:\/\/example\.com/);
    vi.unstubAllGlobals();
  });

  it("replaces unreadable local images by their alt text, keeps unreachable remote ones", async () => {
    vi.stubGlobal("fetch", async () => new Response("", { status: 500 }));
    const { dom } = await exportHtml("![gone](missing.png)\n\n![far](https://example.com/far.png)\n", { embedImages: true });
    expect(dom.querySelector(".image-missing")?.textContent).toBe("gone");
    expect(dom.querySelector("img")?.getAttribute("src")).toBe("https://example.com/far.png");
    vi.unstubAllGlobals();
  });

  it("rewrites local images relative to the output file when not embedding", async () => {
    const { dom } = await exportHtml("![a](pixel.png)\n\n![b](img/deep.png)\n\n![c](https://example.com/c.png)", { embedImages: false }, "/docs/out/notes.html");
    const srcs = [...dom.querySelectorAll("img")].map((i) => i.getAttribute("src"));
    expect(srcs).toEqual(["../pixel.png", "../img/deep.png", "https://example.com/c.png"]);
  });

  it("computes relative URLs", () => {
    expect(relativeUrl("/a/b", "/a/b/c/d.png")).toBe("c/d.png");
    expect(relativeUrl("/a/b", "/a/x/y z.png")).toBe("../x/y%20z.png");
    expect(relativeUrl("C:\\a", "D:\\b\\c.png")).toBeNull();
  });

  it("keeps task checkboxes disabled, internal anchors, footnote links and diagrams", async () => {
    const { dom } = await exportHtml(SAMPLE_MD);
    const boxes = [...dom.querySelectorAll<HTMLInputElement>("input[type=checkbox]")];
    expect(boxes).toHaveLength(2);
    expect(boxes.every((b) => b.hasAttribute("disabled"))).toBe(true);
    expect(dom.getElementById("second-part")).not.toBeNull();
    expect(dom.querySelector('a[href="#second-part"]')).not.toBeNull();
    const ref = dom.querySelector("sup.footnote-ref a")!;
    expect(dom.getElementById(ref.getAttribute("href")!.slice(1))).not.toBeNull();
    expect(dom.querySelector(".mermaid-diagram svg text")?.textContent).toBe("A to B");
  });

  it("embeds only the KaTeX fonts the formulas use, as woff2 data URIs", async () => {
    const plain = await exportHtml("$a+b$");
    const rich = await exportHtml("$\\mathbb{R} \\mathbf{x} \\sum_{i}^{n} \\left( \\frac12 \\right)$");
    const faces = (text: string) => [...text.matchAll(/font-family:"(KaTeX_[A-Za-z0-9]+)"/g)].length;
    expect(faces(plain.text)).toBeGreaterThan(0);
    expect(faces(rich.text)).toBeGreaterThan(faces(plain.text));
    expect(faces(rich.text)).toBeLessThan(20);
    expect(rich.text).toMatch(/src:url\("data:[^"]*;base64,[A-Za-z0-9+/=]+"\) format\("woff2"\)/);
    expect(rich.text).not.toMatch(/url\((?!"?data:)/); // no external url() anywhere
    expect(rich.dom.querySelector(".katex-mathml math")).not.toBeNull();
  });

  it("embeds no font at all without math", async () => {
    const { text } = await exportHtml("# no math");
    expect(text).not.toContain("@font-face");
  });

  it("detects font faces from KaTeX classes", () => {
    const html = '<span class="katex-html"><span class="mathnormal">x</span><span class="mathbb amsrm">R</span></span>';
    expect(usedFontFaces(html)).toEqual(["KaTeX_AMS-Regular", "KaTeX_Main-Regular", "KaTeX_Math-Italic"]);
    expect(usedFontFaces("<p>text</p>")).toEqual([]);
  });
});
