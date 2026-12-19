import { describe, expect, it } from "vitest";
import { renderMarkdown } from "./index";
import { filterStyle, sanitizeHtml, sanitizeSvg } from "./sanitize";

async function render(source: string): Promise<{ html: string; root: HTMLElement }> {
  const { html } = await renderMarkdown(source);
  const root = document.createElement("div");
  root.innerHTML = html;
  return { html, root };
}

/** Everything that could execute script or reach out when the HTML is attached to the DOM. */
function assertInert(root: HTMLElement, html: string): void {
  expect(root.querySelector("script, iframe, object, embed, form, base, meta, link, style, frame, frameset, applet, template")).toBeNull();
  for (const el of root.querySelectorAll("*")) {
    for (const attr of el.attributes) {
      expect(attr.name.startsWith("on"), `${el.tagName} ${attr.name}`).toBe(false);
      if (["href", "src", "xlink:href", "action", "formaction", "data"].includes(attr.name)) {
        expect(attr.value.trim().toLowerCase(), `${el.tagName} ${attr.name}`).not.toMatch(/^(javascript|vbscript|data:text\/html)/);
      }
    }
  }
  // Plain text such as "javascript:" inside text nodes or data-* attributes is harmless: only the DOM matters.
  expect(html.toLowerCase()).not.toMatch(/<script|<iframe|<img[^>]+onerror/);
}

const VECTORS: [string, string][] = [
  ["script tag", "<script>alert(1)</script>"],
  ["script with src", '<script src="https://evil.example/x.js"></script>'],
  ["img onerror", '<img src=x onerror="alert(1)">'],
  ["img onerror, unquoted", "<img src=x onerror=alert(1)//>"],
  ["svg onload", '<svg onload="alert(1)"></svg>'],
  ["svg script", "<svg><script>alert(1)</script></svg>"],
  ["svg animate href", '<svg><a><animate attributeName="href" values="javascript:alert(1)"/><text>x</text></a></svg>'],
  ["svg use external", '<svg><use href="data:image/svg+xml,<svg id=\'x\' xmlns=\'http://www.w3.org/2000/svg\'><script>alert(1)</script></svg>#x"/></svg>'],
  ["svg style", "<svg><style>@import url(https://evil.example/x.css);</style></svg>"],
  ["foreignObject script", "<svg><foreignObject><script>alert(1)</script></foreignObject></svg>"],
  ["iframe", '<iframe src="https://evil.example"></iframe>'],
  ["iframe srcdoc", '<iframe srcdoc="<script>alert(1)</script>"></iframe>'],
  ["object", '<object data="javascript:alert(1)"></object>'],
  ["embed", '<embed src="javascript:alert(1)">'],
  ["form", '<form action="https://evil.example"><input name=a><button>go</button></form>'],
  ["button formaction", '<button formaction="javascript:alert(1)">x</button>'],
  ["base", '<base href="https://evil.example/">'],
  ["meta refresh", '<meta http-equiv="refresh" content="0;url=https://evil.example">'],
  ["link stylesheet", '<link rel="stylesheet" href="https://evil.example/x.css">'],
  ["style element", "<style>body{display:none}</style>"],
  ["style @import", "<style>@import 'https://evil.example/x.css';</style>"],
  ["javascript markdown link", "[x](javascript:alert(1))"],
  ["javascript link, mixed case", "[x](JaVaScRiPt:alert(1))"],
  ["javascript link, entities", "[x](&#106;avascript:alert(1))"],
  ["javascript link, tab", "[x](java\tscript:alert(1))"],
  ["javascript raw anchor", '<a href="javascript:alert(1)">x</a>'],
  ["javascript raw anchor, entity", '<a href="&#x6A;avascript:alert(1)">x</a>'],
  ["vbscript link", '<a href="vbscript:msgbox(1)">x</a>'],
  ["data html link", '<a href="data:text/html,<script>alert(1)</script>">x</a>'],
  ["data html image", "![x](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)"],
  ["file link", '<a href="file:///etc/passwd">x</a>'],
  ["javascript image", "![x](javascript:alert(1))"],
  ["autolink javascript", "<javascript:alert(1)>"],
  ["details ontoggle", '<details open ontoggle="alert(1)"><summary>x</summary></details>'],
  ["input autofocus onfocus", '<input autofocus onfocus="alert(1)">'],
  ["math mtext", '<math><mtext><script>alert(1)</script></mtext></math>'],
  ["math href", '<math href="javascript:alert(1)"><mi>x</mi></math>'],
  ["mXSS noscript", '<noscript><p title="</noscript><img src=x onerror=alert(1)>">'],
  ["mXSS style comment", "<style><!--</style><img src=x onerror=alert(1)>-->"],
  ["mXSS math/style", '<math><mi><style><img src=x onerror=alert(1)></style></mi></math>'],
  ["nested svg/math", '<svg></p><style><a id="</style><img src=x onerror=alert(1)>">'],
  ["image map area", '<img src="a.png" usemap="#m"><map name="m"><area shape="rect" coords="0,0,99,99" href="https://evil.example"></map>'],
  ["srcset", '<img srcset="javascript:alert(1) 1x">'],
  ["event handler uppercase", '<IMG SRC=x ONERROR="alert(1)">'],
  ["body onload", '<body onload="alert(1)">x</body>'],
  ["TeX trust", "$\\href{javascript:alert(1)}{x}$"],
  ["TeX includegraphics", "$\\includegraphics{https://evil.example/x.png}$"],
  ["TeX htmlClass", "$\\htmlClass{x}{y}$ $\\htmlId{x}{y}$ $\\htmlData{a=b}{y}$ $\\htmlStyle{color:red}{y}$"],
  ["code fence attributes", '```"><img src=x onerror=alert(1)>\ncode\n```'],
  ["mermaid source attribute", '```mermaid\n"><img src=x onerror=alert(1)>\n```'],
  ["heading text", "# <img src=x onerror=alert(1)>"],
  ["table", "| <img src=x onerror=alert(1)> |\n|---|\n| x |"],
  ["footnote", "x[^a]\n\n[^a]: <img src=x onerror=alert(1)>"],
  ["front matter", "---\ntitle: <script>alert(1)</script>\n---\nbody"],
  ["callout title", "> [!NOTE] <img src=x onerror=alert(1)>\n> x"],
  ["reference link", "[x][a]\n\n[a]: javascript:alert(1)"],
  ["emoji-like", ":<img src=x onerror=alert(1)>:"],
];

describe("sanitisation", () => {
  for (const [name, source] of VECTORS) {
    it(`neutralises: ${name}`, async () => {
      const { html, root } = await render(source);
      assertInert(root, html);
    });
  }

  it("a forged trust placeholder in the document injects nothing", async () => {
    const { root } = await render('<i data-jsi-trust="0"></i><i data-jsi-trust="99"></i> <script>1</script>\n\n```nolang\n<i data-jsi-trust="0"></i>\n```');
    expect(root.querySelector("script")).toBeNull();
    expect(root.querySelectorAll("[data-jsi-trust]")).toHaveLength(0);
  });

  it("keeps the inline styles KaTeX needs (nothing dropped by the style filter)", async () => {
    const exprs = [
      "\\frac{a}{b}", "\\sqrt{x^2+1}", "\\sqrt[3]{x}", "\\colorbox{yellow}{x}", "\\textcolor{red}{x}", "\\color{blue} y",
      "\\boxed{x}", "\\cancel{x}", "\\rule{2em}{1em}", "\\overbrace{a+b}^{n}", "\\underline{x}", "\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}",
      "\\begin{array}{c|c}a&b\\\\\\hline c&d\\end{array}", "\\sum_{i=0}^{n} i", "\\left( \\frac{1}{2} \\right)", "\\hspace{1em}x", "\\mathbb{R}",
    ];
    const katex = (await import("katex")).default;
    for (const expr of exprs) {
      const original = document.createElement("div");
      original.innerHTML = katex.renderToString(expr, { throwOnError: false, output: "htmlAndMathml", displayMode: true, strict: "ignore" });
      const kept = document.createElement("div");
      kept.innerHTML = (await renderMarkdown(`$$${expr}$$`)).html;
      const count = (root: HTMLElement) => root.querySelectorAll("[style]").length;
      const declarations = (root: HTMLElement) =>
        [...root.querySelectorAll("[style]")].flatMap((el) => (el.getAttribute("style") ?? "").split(";").filter(Boolean)).length;
      expect(count(kept), expr).toBe(count(original));
      expect(declarations(kept), expr).toBe(declarations(original));
      expect(kept.querySelectorAll("svg, path").length, expr).toBe(original.querySelectorAll("svg, path").length);
    }
  });

  it("keeps KaTeX markup (HTML + MathML)", async () => {
    const { root } = await render("$x^2$");
    expect(root.querySelector(".katex-html")).not.toBeNull();
    expect(root.querySelector("math semantics annotation")?.textContent).toBe("x^2");
    expect(root.querySelector(".katex-html [style]")).not.toBeNull();
  });

  it("keeps ids, classes, data attributes, checkboxes and safe links", async () => {
    const { root } = await render('# T\n\n- [x] a\n\n<span class="c" data-x="1" id="myid">s</span> [m](mailto:a@b.c) [h](https://a.b/c?d=1#e) [r](rel/p.md#x) [t](#top)');
    expect(root.querySelector("h1#t")).not.toBeNull();
    expect(root.querySelector("span.c[data-x='1']#myid")).not.toBeNull();
    expect(root.querySelector("input[type=checkbox]")).not.toBeNull();
    expect([...root.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual([
      "mailto:a@b.c", "https://a.b/c?d=1#e", "rel/p.md#x", "#top",
    ]);
  });

  it("keeps verbatim data-source / data-tex that contain angle brackets", async () => {
    const { root } = await render("```mermaid\nA --> B\n```\n\n$a]>b$");
    expect(root.querySelector(".mermaid-diagram")?.getAttribute("data-source")).toBe("A --> B\n");
    expect(root.querySelector(".math-inline")?.getAttribute("data-tex")).toBe("a]>b");
  });

  it("restricts inline styles to harmless declarations", () => {
    expect(filterStyle("position:fixed;top:0;left:0;width:100vw;height:100vh;z-index:9999")).toBe("top:0;left:0;width:100vw;height:100vh");
    expect(filterStyle("background-color:red;background-image:url(https://evil.example/x.png)")).toBe("background-color:red");
    expect(filterStyle("color:expression(alert(1));width:10px")).toBe("width:10px");
    expect(filterStyle("height:0.8em;margin-right:0.05em;top:-3.063em")).toBe("height:0.8em;margin-right:0.05em;top:-3.063em");
  });

  it("strips position:fixed overlays from raw HTML", async () => {
    const { html } = await render('<div style="position:fixed;top:0;left:0;width:100%;height:100%">x</div>');
    expect(html).not.toContain("fixed");
  });

  it("turns any <input> into a checkbox", () => {
    const out = sanitizeHtml('<input type="text" value="x" name="n" formaction="https://e.x"><input type="password">');
    const root = document.createElement("div");
    root.innerHTML = out;
    for (const input of root.querySelectorAll("input")) {
      expect(input.getAttribute("type")).toBe("checkbox");
      expect(input.hasAttribute("value")).toBe(false);
      expect(input.hasAttribute("name")).toBe(false);
    }
  });

  it("resolveUrl runs after sanitisation and cannot see forbidden URLs", () => {
    const seen: string[] = [];
    sanitizeHtml('<img src="javascript:alert(1)"><img src="ok.png"><a href="file:///x">f</a>', (url) => (seen.push(url), url));
    expect(seen).toEqual(["ok.png"]);
  });

  it("allows the asset: scheme returned by the platform", () => {
    expect(sanitizeHtml('<img src="asset://localhost/%2Fa%2Fb.png">')).toContain("asset://localhost");
  });

  it("sanitizeSvg keeps diagram structure and drops scripts", () => {
    const out = sanitizeSvg(
      '<svg viewBox="0 0 10 10"><style>#a{fill:red}</style><g><rect id="a" width="5" height="5" onclick="alert(1)"/><text>t</text></g><script>alert(1)</script></svg>',
    );
    expect(out).toContain("<rect");
    expect(out).toContain("<style>");
    expect(out).toContain("<text>");
    expect(out).not.toContain("script");
    expect(out).not.toContain("onclick");
  });
});
