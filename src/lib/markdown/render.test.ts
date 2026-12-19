import { describe, expect, it } from "vitest";
import { extractOutline, renderDocument, renderMarkdown } from "./index";

async function html(source: string, options = {}): Promise<string> {
  return (await renderMarkdown(source, options)).html;
}

function dom(htmlText: string): HTMLElement {
  const el = document.createElement("div");
  el.innerHTML = htmlText;
  return el;
}

describe("CommonMark + GFM", () => {
  it("renders tables, strikethrough, autolinks and task lists", async () => {
    const out = dom(await html("| a | b |\n|---|---|\n| 1 | 2 |\n\n~~gone~~ https://example.com\n\n- [x] done\n- [ ] todo\n"));
    expect(out.querySelector("table th")?.textContent).toBe("a");
    expect(out.querySelector("s")?.textContent).toBe("gone");
    expect(out.querySelector("a[href='https://example.com']")).not.toBeNull();
    const list = out.querySelector("ul.contains-task-list")!;
    const items = list.querySelectorAll("li.task-list-item > input[type=checkbox]");
    expect(items).toHaveLength(2);
    expect((items[0] as HTMLInputElement).checked).toBe(true);
    expect((items[1] as HTMLInputElement).checked).toBe(false);
    expect((items[1] as HTMLInputElement).disabled).toBe(false);
  });

  it("does not linkify file names but links www domains", async () => {
    const out = dom(await html("see README.md and www.example.com"));
    const links = [...out.querySelectorAll("a")].map((a) => a.textContent);
    expect(links).toEqual(["www.example.com"]);
  });

  it("nested task lists keep the vocabulary", async () => {
    const out = dom(await html("- [ ] a\n  - [x] b\n"));
    expect(out.querySelectorAll("ul.contains-task-list")).toHaveLength(2);
  });
});

describe("options", () => {
  it("emoji on/off", async () => {
    expect(await html(":smile:", { emoji: true })).toContain("😄");
    expect(await html(":smile:", { emoji: false })).toContain(":smile:");
    expect(await html(":)", { emoji: true })).not.toContain("😃");
  });

  it("footnotes on/off", async () => {
    const src = "text[^1]\n\n[^1]: note\n";
    const on = dom(await html(src, { footnotes: true }));
    expect(on.querySelector("sup.footnote-ref")).not.toBeNull();
    expect(on.querySelector("section.footnotes")).not.toBeNull();
    expect(dom(await html(src, { footnotes: false })).querySelector("section.footnotes")).toBeNull();
  });

  it("callouts on/off", async () => {
    const src = "> [!WARNING]\n> careful\n";
    const on = dom(await html(src, { callouts: true }));
    const alert = on.querySelector("div.markdown-alert.markdown-alert-warning")!;
    expect(alert).not.toBeNull();
    expect(alert.querySelector("p.markdown-alert-title")?.textContent).toBe("Warning");
    expect(dom(await html(src, { callouts: false })).querySelector(".markdown-alert")).toBeNull();
    for (const kind of ["note", "tip", "important", "caution"]) {
      expect(dom(await html(`> [!${kind.toUpperCase()}]\n> x`)).querySelector(`.markdown-alert-${kind}`)).not.toBeNull();
    }
  });

  it("toc on/off", async () => {
    const src = "[TOC]\n\n# A\n\n## B\n\n## C\n\n### D\n";
    const on = dom(await html(src, { toc: true }));
    const nav = on.querySelector("nav.table-of-contents")!;
    expect(nav).not.toBeNull();
    expect([...nav.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual(["#a", "#b", "#c", "#d"]);
    expect(nav.querySelectorAll("ul ul")).toHaveLength(2);
    expect(dom(await html("[[toc]]\n\n# A", { toc: true })).querySelector("nav.table-of-contents")).not.toBeNull();
    expect(dom(await html(src, { toc: false })).querySelector("nav.table-of-contents")).toBeNull();
  });

  it("breaks on/off", async () => {
    expect(await html("a\nb", { breaks: true })).toContain("<br>");
    expect(await html("a\nb", { breaks: false })).not.toContain("<br>");
  });

  it("linkify on/off", async () => {
    expect(await html("https://example.com", { linkify: true })).toContain("<a ");
    expect(await html("https://example.com", { linkify: false })).not.toContain("<a ");
  });

  it("typographer on/off", async () => {
    expect(await html('"quoted" (c)', { typographer: true })).toContain("©");
    expect(await html('"quoted" (c)', { typographer: false })).toContain("(c)");
  });

  it("math off leaves dollars alone", async () => {
    const out = await html("$x^2$", { math: false });
    expect(out).not.toContain("katex");
    expect(out).toContain("$x^2$");
  });

  it("mermaid off renders a plain code block", async () => {
    const out = dom(await html("```mermaid\ngraph TD; A-->B\n```", { mermaid: false }));
    expect(out.querySelector(".mermaid-diagram")).toBeNull();
    expect(out.querySelector("pre > code.language-mermaid")).not.toBeNull();
  });

  it("deflist", async () => {
    expect(dom(await html("Term\n: Definition\n")).querySelector("dl > dt")?.textContent).toBe("Term");
  });
});

describe("code blocks", () => {
  it("highlights known languages", async () => {
    const out = dom(await html("```js\nconst a = 1;\n```"));
    const code = out.querySelector("pre > code.hljs.language-js")!;
    expect(code.querySelector(".hljs-keyword")?.textContent).toBe("const");
  });

  it("lazy-loads languages that are not in the common set", async () => {
    const out = dom(await html('```rust\nfn main() { let x = "a"; }\n```'));
    expect(out.querySelector("code.language-rust .hljs-keyword")).not.toBeNull();
  });

  it("falls back to escaped text for unknown languages and no language", async () => {
    const a = dom(await html("```nosuchlang\n<b>x</b>\n```"));
    expect(a.querySelector("code")?.textContent).toBe("<b>x</b>\n");
    expect(a.querySelector("b")).toBeNull();
    const b = dom(await html("```\nplain <i>\n```"));
    expect(b.querySelector("code.hljs")?.textContent).toBe("plain <i>\n");
  });

  it("aliases", async () => {
    const out = dom(await html("```ts\nconst a: number = 1;\n```\n\n```sh\necho hi\n```"));
    expect(out.querySelectorAll(".hljs-keyword, .hljs-built_in").length).toBeGreaterThan(0);
  });
});

describe("mermaid placeholders", () => {
  it("emits div.mermaid-diagram with data-source", async () => {
    const out = dom(await html("```mermaid\ngraph TD\n  A-->B\n```", { sourceMap: true }));
    const el = out.querySelector("div.mermaid-diagram")!;
    expect(el.getAttribute("data-source")).toBe("graph TD\n  A-->B\n");
    expect(el.getAttribute("data-line")).toBe("0");
  });
});

describe("headings, slugs and outline", () => {
  const doc = [
    "---",
    "title: My doc",
    "---",
    "# Hello, *World*!",
    "",
    "## Repeat",
    "",
    "## Repeat",
    "",
    "## Repeat",
    "",
    "Setext one",
    "==========",
    "",
    "Setext two",
    "----------",
    "",
    "```md",
    "# not a heading",
    "```",
    "",
    "### Café `code` [link](http://x.y)",
    "",
    "#### Trailing hashes ####",
    "",
    "# ",
    "",
    "~~~",
    "## fenced",
    "~~~",
    "",
    "###### Six",
  ].join("\n");

  it("heading ids equal OutlineItem.id from extractOutline", async () => {
    const result = await renderMarkdown(doc, { sourceMap: true });
    const quick = extractOutline(doc);
    expect(quick).toEqual(result.outline);
    const body = dom(result.html);
    for (const item of quick) {
      const h = body.querySelector(`h${item.level}[id="${item.id}"]`);
      expect(h, item.id).not.toBeNull();
      expect(h!.getAttribute("data-line")).toBe(String(item.line));
    }
  });

  it("produces the expected slugs", () => {
    const outline = extractOutline(doc);
    expect(outline.map((o) => o.id)).toEqual([
      "hello-world", "repeat", "repeat-1", "repeat-2", "setext-one", "setext-two", "café-code-link", "trailing-hashes", "section", "six",
    ]);
    expect(outline[0]).toEqual({ level: 1, text: "Hello, World!", line: 3, id: "hello-world" });
    expect(outline.find((o) => o.id === "setext-one")).toMatchObject({ level: 1, line: 11 });
    expect(outline.find((o) => o.id === "setext-two")).toMatchObject({ level: 2, line: 14 });
  });

  it("title: front matter, else first h1, else null", async () => {
    expect((await renderMarkdown("---\ntitle: FM\n---\n# H1")).title).toBe("FM");
    expect((await renderMarkdown("## sub\n\n# Main title")).title).toBe("Main title");
    expect((await renderMarkdown("just text")).title).toBeNull();
  });

  it("extractOutline is fast on big documents", () => {
    const big = Array.from({ length: 20000 }, (_, i) => (i % 50 === 0 ? `## Section ${i}` : `text line ${i}`)).join("\n");
    const start = performance.now();
    const out = extractOutline(big);
    expect(out).toHaveLength(400);
    expect(performance.now() - start).toBeLessThan(200);
  });
});

describe("outline equals the renderer outline", () => {
  const cases: [string, string][] = [
    ["thematic break before setext", "---\nTitle\n===\n\ntext\n"],
    ["thematic break variants", "***\n\n___\n\n- - -\n\n# After\n"],
    ["heading in list item", "- item\n  # not top level\n\n# Real\n"],
    ["heading in nested list", "1. one\n   - two\n     # nested\n\n## Real\n"],
    ["heading in html block", "<div>\n# inside\n</div>\n\n# Outside\n"],
    ["heading in html comment", "<!--\n# hidden\n-->\n\n# Shown\n"],
    ["heading in math block", "$$\n# x\n===\n$$\n\n# Shown\n"],
    ["heading in blockquote", "> # quoted\n\n# Top\n"],
    ["heading in fenced code in list", "- a\n  ```\n  # code\n  ```\n\n# Top\n"],
    ["indented code", "    # code\n\n# Top\n"],
    ["setext after list", "- a\n\nTitle\n---\n"],
    ["multi-line setext", "line one\nline two\n===\n"],
    ["duplicate slugs everywhere", "# A\n\n## A\n\nA\n=\n\n# a\n"],
    ["tilde fence containing backtick fence", "~~~\n```\n# x\n~~~\n\n# Top\n"],
    ["unclosed fence", "# Top\n\n```\n# inside\n"],
    ["unclosed math", "$$\n# kept\n"],
    ["emphasis and links in headings", "# **Bold** _it_ [link](u) `code` <b>x</b>\n\n## snake_case_name\n"],
    ["emoji and unicode", "# Ünïcödé 😄 title\n\n## 日本語 見出し\n"],
    ["crlf", "# One\r\n\r\n## Two\r\n"],
  ];
  for (const [name, source] of cases) {
    it(name, async () => {
      const rendered = await renderMarkdown(source, { sourceMap: true, toc: false });
      expect(extractOutline(source)).toEqual(rendered.outline);
    });
  }
});

describe("front matter", () => {
  it("is parsed, returned and not rendered", async () => {
    const r = await renderMarkdown("---\ntitle: T\ntags: [a, b]\n---\n\nBody\n", { sourceMap: true });
    expect(r.frontMatter).toEqual({ title: "T", tags: ["a", "b"] });
    expect(r.html).not.toContain("title");
    expect(dom(r.html).querySelector("p")?.getAttribute("data-line")).toBe("5");
  });

  it("a leading thematic break is not front matter", async () => {
    const r = await renderMarkdown("---\n\nSome text\n\n---\n");
    expect(r.frontMatter).toBeNull();
    expect(r.html).toContain("Some text");
  });

  it("invalid YAML gives null front matter without throwing", async () => {
    const r = await renderMarkdown("---\nkey: [unclosed\n---\n# x");
    expect(r.frontMatter).toBeNull();
  });
});

describe("source map", () => {
  it("adds 0-based data-line to block elements only when enabled", async () => {
    const src = "# H\n\npara\n\n- a\n- b\n\n> quote\n\n```js\nx\n```\n\n---\n\n| a |\n|---|\n| 1 |\n";
    const out = dom(await html(src, { sourceMap: true }));
    const line = (sel: string) => out.querySelector(sel)?.getAttribute("data-line");
    expect(line("h1")).toBe("0");
    expect(line("p")).toBe("2");
    expect(line("ul")).toBe("4");
    expect(out.querySelectorAll("li")[1].getAttribute("data-line")).toBe("5");
    expect(line("blockquote")).toBe("7");
    expect(line("pre")).toBe("9");
    expect(line("hr")).toBe("13");
    expect(line("table")).toBe("15");
    expect(dom(await html(src, { sourceMap: false })).querySelector("[data-line]")).toBeNull();
  });

  it("covers math blocks, callouts and the TOC", async () => {
    const out = dom(await html("para\n\n$$\nx\n$$\n\n> [!NOTE]\n> n\n\n[TOC]\n", { sourceMap: true }));
    expect(out.querySelector(".math-block")?.getAttribute("data-line")).toBe("2");
    expect(out.querySelector(".markdown-alert")?.getAttribute("data-line")).toBe("6");
    expect(out.querySelector(".table-of-contents")?.getAttribute("data-line")).toBe("9");
  });
});

describe("math", () => {
  it("renders inline and block math with data-tex", async () => {
    const out = dom(await html("Inline $a^2 + b^2$ here.\n\n$$\n\\int_0^1 x\\,dx\n$$\n"));
    const inline = out.querySelector("span.math-inline")!;
    expect(inline.getAttribute("data-tex")).toBe("a^2 + b^2");
    expect(inline.querySelector(".katex")).not.toBeNull();
    const block = out.querySelector("div.math-block")!;
    expect(block.getAttribute("data-tex")).toBe("\\int_0^1 x\\,dx");
    expect(block.querySelector(".katex-display")).not.toBeNull();
  });

  it("does not treat prices as math", async () => {
    const out = await html("It costs $5 and $10 in total.");
    expect(out).not.toContain("katex");
    expect(out).toContain("$5 and $10");
  });

  it("handles single-line $$ and escaped dollars", async () => {
    const out = dom(await html("$$ E = mc^2 $$\n\nprice \\$5 and \\$6"));
    expect(out.querySelector("div.math-block")?.getAttribute("data-tex")).toBe("E = mc^2");
    expect(out.textContent).toContain("$5 and $6");
  });

  it("does not swallow the document when $$ is unclosed", async () => {
    const out = dom(await html("$$\nunclosed\n\n# Heading\n"));
    expect(out.querySelector("h1")).not.toBeNull();
  });

  it("supports $$ inline in a paragraph and ```math fences", async () => {
    const out = dom(await html("a $$x+y$$ b\n\n```math\nz^2\n```\n"));
    expect(out.querySelectorAll(".math-inline .katex-display")).toHaveLength(1);
    expect(out.querySelector("div.math-block")?.getAttribute("data-tex")).toBe("z^2");
  });

  it("dollars in code spans are untouched", async () => {
    const out = dom(await html("`$a$` and $b$"));
    expect(out.querySelector("code")?.textContent).toBe("$a$");
    expect(out.querySelectorAll(".math-inline")).toHaveLength(1);
  });

  it("invalid TeX renders an error, never throws", async () => {
    const out = dom(await html("$\\frac{1}{$ and $$\\badcommand{$$"));
    expect(out.querySelectorAll(".math-inline").length).toBeGreaterThan(0);
    expect(out.querySelector(".katex-error, .math-error")).not.toBeNull();
  });

  it("mathOutput", async () => {
    const mathml = await html("$x$", { mathOutput: "mathml" });
    expect(mathml).toContain("<math");
    expect(mathml).not.toContain("katex-html");
    const onlyHtml = await html("$x$", { mathOutput: "html" });
    expect(onlyHtml).toContain("katex-html");
    expect(onlyHtml).not.toContain("<math");
    const both = await html("$x$");
    expect(both).toContain("<math");
    expect(both).toContain("katex-html");
    expect(both).toContain("<annotation");
  });
});

describe("resolveUrl", () => {
  it("is applied to images and links, markdown and raw HTML", async () => {
    const calls: string[] = [];
    const out = dom(
      await html('![a](img/a.png) [l](page.md) <img src="raw.png"> <a href="https://x.y/">x</a>', {
        resolveUrl: (url: string, kind: "image" | "link") => {
          calls.push(`${kind}:${url}`);
          return kind === "image" ? `asset://localhost/${url}` : `L:${url}`;
        },
      }),
    );
    expect([...out.querySelectorAll("img")].map((i) => i.getAttribute("src"))).toEqual([
      "asset://localhost/img/a.png",
      "asset://localhost/raw.png",
    ]);
    expect([...out.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual(["L:page.md", "L:https://x.y/"]);
    expect(calls).toContain("image:img/a.png");
  });

  it("never sees javascript: urls", async () => {
    const seen: string[] = [];
    await html("[x](javascript:alert(1)) <a href=\"javascript:alert(2)\">y</a>", {
      resolveUrl: (url: string) => (seen.push(url), url),
    });
    expect(seen.join()).not.toContain("javascript");
  });
});

describe("renderDocument", () => {
  it("returns a measurable element and disposes it", async () => {
    const r = await renderDocument("# Hi\n\ntext", { theme: "dark" });
    expect(r.element.isConnected).toBe(true);
    expect(r.element.classList.contains("markdown-body")).toBe(true);
    expect(r.element.dataset.scheme).toBe("dark");
    expect(r.element.querySelector("h1")?.textContent).toBe("Hi");
    r.dispose();
    expect(r.element.isConnected).toBe(false);
  });
});

describe("performance", () => {
  it("renders a 5000-line mixed document", async () => {
    const parts: string[] = [];
    for (let i = 0; i < 250; i++) {
      parts.push(
        `## Section ${i}`,
        "",
        `Paragraph with **bold**, *italic*, \`code\`, a [link](https://example.com/${i}) and math $x_${i}^2$.`,
        "",
        "- item one",
        "- [x] done",
        "- [ ] todo",
        "",
        "| a | b | c |",
        "|---|---|---|",
        "| 1 | 2 | 3 |",
        "",
        "```js",
        `const value${i} = ${i};`,
        "console.log(value);",
        "```",
        "",
        "> quote line",
        "> [!NOTE]",
        "> note",
        "",
        "Plain text line a",
        "Plain text line b",
        "Plain text line c",
        "",
      );
    }
    const source = parts.join("\n");
    expect(source.split("\n").length).toBeGreaterThanOrEqual(5000);
    await renderMarkdown(source, { sourceMap: true }); // warm up (parser, KaTeX, highlight)
    const runs: number[] = [];
    for (let i = 0; i < 3; i++) {
      const start = performance.now();
      await renderMarkdown(source, { sourceMap: true });
      runs.push(performance.now() - start);
    }
    console.info(`[perf] 5000-line render (jsdom, warm): ${runs.map((r) => r.toFixed(1)).join(" / ")} ms`);
    expect(Math.min(...runs)).toBeLessThan(2000);
  });
});
