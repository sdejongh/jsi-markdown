import { describe, expect, it } from "vitest";
import { blocksFor, parseXml } from "../model/test-utils";
import type { Block, MathNode } from "../model/types";
import { mathmlToOmml, UnsupportedMath } from "./omml";

const M = "http://schemas.openxmlformats.org/officeDocument/2006/math";

async function mathml(tex: string): Promise<MathNode> {
  const blocks = await blocksFor(`$$\n${tex}\n$$\n`);
  const block = blocks[0] as Extract<Block, { type: "math" }>;
  if (!block.math.mathml) throw new Error(`KaTeX failed for ${tex}`);
  return block.math.mathml;
}

async function omml(tex: string): Promise<Document> {
  const xml = mathmlToOmml(await mathml(tex));
  return parseXml(`<m:oMath xmlns:m="${M}">${xml}</m:oMath>`);
}

const tags = (doc: Document, name: string) => Array.from(doc.getElementsByTagName(`m:${name}`));
const val = (el: Element | undefined) => el?.getAttribute("m:val") ?? null;

describe("MathML -> OMML", () => {
  it("fractions, binomials and scripts", async () => {
    const doc = await omml("\\frac{a}{b} + x^2 + y_i + z_i^2 + \\binom{n}{k}");
    const fractions = tags(doc, "f");
    expect(fractions).toHaveLength(2);
    expect(fractions[0].getElementsByTagName("m:num")[0].textContent).toBe("a");
    expect(fractions[0].getElementsByTagName("m:den")[0].textContent).toBe("b");
    expect(val(tags(doc, "type")[0])).toBe("noBar");
    expect(tags(doc, "sSup")).toHaveLength(1);
    expect(tags(doc, "sSub")).toHaveLength(1);
    expect(tags(doc, "sSubSup")).toHaveLength(1);
  });

  it("radicals", async () => {
    const doc = await omml("\\sqrt{x} + \\sqrt[3]{y}");
    const rads = tags(doc, "rad");
    expect(rads).toHaveLength(2);
    expect(val(rads[0].getElementsByTagName("m:degHide")[0])).toBe("1");
    expect(rads[1].getElementsByTagName("m:deg")[0].textContent).toBe("3");
  });

  it("n-ary operators with limits absorb their body", async () => {
    const doc = await omml("\\sum_{i=1}^{n} i^2 = \\int_0^1 f(x)\\,dx");
    const nary = tags(doc, "nary");
    expect(nary).toHaveLength(2);
    expect(val(nary[0].getElementsByTagName("m:chr")[0])).toBe("∑");
    expect(val(nary[0].getElementsByTagName("m:limLoc")[0])).toBe("undOvr");
    expect(nary[0].getElementsByTagName("m:sub")[0].textContent).toBe("i=1");
    expect(nary[0].getElementsByTagName("m:sup")[0].textContent).toBe("n");
    // The body stops at "=".
    const sumBody = Array.from(nary[0].children).find((c) => c.tagName === "m:e")!;
    expect(sumBody.textContent).toBe("i2");
    expect(val(nary[1].getElementsByTagName("m:chr")[0])).toBe("∫");
    expect(val(nary[1].getElementsByTagName("m:limLoc")[0])).toBe("subSup");
  });

  it("an n-ary operator without limits hides them", async () => {
    const doc = await omml("\\sum x");
    const pr = tags(doc, "naryPr")[0];
    expect(val(pr.getElementsByTagName("m:subHide")[0])).toBe("1");
    expect(val(pr.getElementsByTagName("m:supHide")[0])).toBe("1");
    // Every argument element is present even when empty.
    expect(tags(doc, "sub")).toHaveLength(1);
    expect(tags(doc, "sup")).toHaveLength(1);
  });

  it("delimiters and matrices", async () => {
    const doc = await omml("\\left( \\frac{1}{2} \\right] + \\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}");
    const delimiters = tags(doc, "d");
    expect(delimiters.length).toBeGreaterThanOrEqual(2);
    expect(val(delimiters[0].getElementsByTagName("m:begChr")[0])).toBe("(");
    expect(val(delimiters[0].getElementsByTagName("m:endChr")[0])).toBe("]");
    const matrix = tags(doc, "m")[0];
    expect(matrix.getElementsByTagName("m:mr")).toHaveLength(2);
    expect(matrix.getElementsByTagName("m:mr")[0].getElementsByTagName("m:e")).toHaveLength(2);
    expect(val(matrix.getElementsByTagName("m:count")[0])).toBe("2");
  });

  it("accents, bars, braces and limits", async () => {
    const doc = await omml("\\hat{y} + \\vec{v} + \\overline{AB} + \\underline{c} + \\overbrace{x+y}^{n} + \\lim_{x \\to 0} f");
    expect(tags(doc, "acc").map((a) => val(a.getElementsByTagName("m:chr")[0]))).toEqual(["\u0302", "\u20D7"]);
    expect(tags(doc, "bar").map((b) => val(b.getElementsByTagName("m:pos")[0]))).toEqual(["top", "bot"]);
    expect(tags(doc, "groupChr")).toHaveLength(1);
    expect(tags(doc, "limLow").length).toBeGreaterThanOrEqual(1);
  });

  it("text, upright functions and variants", async () => {
    const doc = await omml("\\text{if } \\sin x \\in \\mathbb{R}");
    const runs = tags(doc, "r");
    const nor = runs.find((r) => r.getElementsByTagName("m:nor").length > 0);
    expect(nor?.textContent).toContain("if");
    const sin = runs.find((r) => r.textContent === "sin");
    expect(val(sin?.getElementsByTagName("m:sty")[0])).toBe("p");
    const r = runs.find((run) => run.textContent === "R");
    expect(val(r?.getElementsByTagName("m:scr")[0])).toBe("double-struck");
  });

  it("escapes markup in operators", async () => {
    const doc = await omml("a < b \\& c > d");
    expect(doc.documentElement.textContent).toBe("a<b&c>d");
  });

  it("unsupported constructs throw UnsupportedMath", () => {
    expect(() => mathmlToOmml({ tag: "maction", attrs: {}, children: [] })).toThrow(UnsupportedMath);
    expect(() => mathmlToOmml({ tag: "mrow", attrs: {}, children: [{ tag: "mfrac", attrs: {}, children: [] }] })).toThrow(UnsupportedMath);
  });

  it("converts a broad set of formulas to well-formed OMML", async () => {
    const formulas = [
      "e^{i\\pi} + 1 = 0",
      "\\prod_{k=1}^{n} \\frac{k}{k+1}",
      "\\oint_C \\vec{F} \\cdot d\\vec{r}",
      "\\begin{aligned} a &= b + c \\\\ d &= e \\end{aligned}",
      "\\begin{cases} 1 & x > 0 \\\\ 0 & \\text{otherwise} \\end{cases}",
      "\\underbrace{a + b}_{\\text{sum}}",
      "\\tilde{x} \\dot{y} \\ddot{z} \\bar{w}",
      "\\left\\{ x \\mid x > 0 \\right\\}",
      "\\boxed{E = mc^2}",
      "\\phantom{x} \\color{red}{y}",
      "\\mathbf{v} \\mathcal{L} \\mathfrak{g} \\mathrm{d}x",
      "{}_{a}^{b}X",
    ];
    for (const tex of formulas) {
      const doc = await omml(tex);
      expect(doc.documentElement.childNodes.length, tex).toBeGreaterThan(0);
    }
  });
});
