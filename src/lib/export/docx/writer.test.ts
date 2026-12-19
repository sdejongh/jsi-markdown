import { describe, expect, it } from "vitest";
import { all, documentFor, parseXml, text, unzip } from "../model/test-utils";
import { exportDocxWith } from "./index";
import { fakeDeps } from "../model/test-utils";
import { sampleContext } from "../model/sample";
import { writeDocx } from "./writer";

const REQUIRED = [
  "[Content_Types].xml",
  "_rels/.rels",
  "docProps/core.xml",
  "docProps/app.xml",
  "word/document.xml",
  "word/_rels/document.xml.rels",
  "word/styles.xml",
  "word/numbering.xml",
  "word/settings.xml",
  "word/footnotes.xml",
  "word/footer1.xml",
];

async function docxFor(markdown?: string, overrides = {}) {
  const files = unzip(writeDocx(await documentFor(markdown, overrides)));
  const xml = (name: string) => parseXml(text(files[name]));
  return { files, xml, document: xml("word/document.xml") };
}

const val = (el: Element | undefined, name = "w:val") => el?.getAttribute(name) ?? null;
const styleOf = (p: Element) => val(p.getElementsByTagName("w:pStyle")[0]);

describe("DOCX package", () => {
  it("contains the required parts, all well-formed, with consistent relationships", async () => {
    const { files, xml } = await docxFor();
    for (const name of REQUIRED) expect(files[name], name).toBeDefined();
    for (const [name, bytes] of Object.entries(files)) {
      if (name.endsWith(".xml") || name.endsWith(".rels")) expect(() => parseXml(text(bytes)), name).not.toThrow();
    }
    const rels = all(xml("word/_rels/document.xml.rels"), "Relationship");
    for (const rel of rels) {
      if (rel.getAttribute("TargetMode") === "External") continue;
      expect(files[`word/${rel.getAttribute("Target")}`], rel.getAttribute("Target")!).toBeDefined();
    }
    // Every r:id / r:embed used in the document resolves.
    const ids = new Set(rels.map((r) => r.getAttribute("Id")));
    const used = [...text(files["word/document.xml"]).matchAll(/r:(?:id|embed)="([^"]+)"/g)].map((m) => m[1]);
    expect(used.length).toBeGreaterThan(0);
    for (const id of used) expect(ids.has(id), id).toBe(true);
    // Media have a content type.
    const types = text(files["[Content_Types].xml"]);
    expect(types).toContain('Extension="png"');
  });

  it("writes metadata", async () => {
    const { xml } = await docxFor();
    const core = xml("docProps/core.xml");
    expect(all(core, "dc:title")[0].textContent).toBe('Quarterly Report <Draft> & "Notes"');
    expect(all(core, "dc:creator")[0].textContent).toBe("Ada Lovelace");
    expect(all(core, "dc:language")[0].textContent).toBe("en");
    expect(all(core, "dcterms:created")[0].textContent).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  });

  it("title block and headings use built-in styles with bookmarks", async () => {
    const { document, xml } = await docxFor();
    const paragraphs = all(document, "w:p");
    expect(styleOf(paragraphs[0])).toBe("Title");
    expect(paragraphs.some((p) => styleOf(p) === "Date")).toBe(true);
    const h1 = paragraphs.find((p) => styleOf(p) === "Heading1" && p.textContent === "Introduction")!;
    expect(val(h1.getElementsByTagName("w:bookmarkStart")[0], "w:name")).toBe("introduction");
    const styles = xml("word/styles.xml");
    const heading2 = all(styles, "w:style").find((s) => s.getAttribute("w:styleId") === "Heading2")!;
    expect(val(heading2.getElementsByTagName("w:name")[0])).toBe("heading 2");
    expect(val(heading2.getElementsByTagName("w:outlineLvl")[0])).toBe("1");
  });

  it("internal links point to heading bookmarks; external links use relationships", async () => {
    const { document, xml } = await docxFor();
    const links = all(document, "w:hyperlink");
    const internal = links.find((l) => l.textContent === "code section")!;
    expect(internal.getAttribute("w:anchor")).toBe("code_blocks");
    const external = links.find((l) => l.textContent === "link to example")!;
    const rel = all(xml("word/_rels/document.xml.rels"), "Relationship").find((r) => r.getAttribute("Id") === external.getAttribute("r:id"))!;
    expect(rel.getAttribute("TargetMode")).toBe("External");
    expect(rel.getAttribute("Target")).toBe("https://example.com/a%20b?q=1&r=2&x=%3Cy%3E");
  });

  it("table of contents is a TOC field pre-filled with links", async () => {
    const { document } = await docxFor();
    const instr = all(document, "w:instrText").map((i) => i.textContent);
    expect(instr.some((t) => t?.includes("TOC \\o"))).toBe(true);
    const tocEntries = all(document, "w:p").filter((p) => /^TOC\d$/.test(styleOf(p) ?? ""));
    expect(tocEntries.map((p) => p.textContent)).toContain("Lists");
    const kinds = all(document, "w:fldChar").map((f) => f.getAttribute("w:fldCharType"));
    expect(kinds.filter((k) => k === "begin")).toHaveLength(kinds.filter((k) => k === "end").length);
  });

  it("lists use numbering definitions with restarts and nesting levels", async () => {
    const { document, xml } = await docxFor();
    const numbering = xml("word/numbering.xml");
    const nums = all(numbering, "w:num");
    expect(nums.length).toBeGreaterThanOrEqual(4);
    const starts = all(numbering, "w:startOverride").map((s) => val(s));
    expect(starts).toContain("1");
    expect(starts).toContain("5");
    const levels = new Set(all(document, "w:numPr").map((n) => val(n.getElementsByTagName("w:ilvl")[0])));
    expect([...levels].sort()).toEqual(["0", "1", "2", "3"]);
    // Every numId used is defined.
    const defined = new Set(nums.map((n) => n.getAttribute("w:numId")));
    for (const n of all(document, "w:numId")) expect(defined.has(val(n))).toBe(true);
    // Task items carry check boxes instead of bullets.
    expect(document.documentElement.textContent).toContain("\u2612");
    expect(document.documentElement.textContent).toContain("\u2610");
  });

  it("code blocks preserve indentation and line breaks", async () => {
    const { document } = await docxFor();
    const code = all(document, "w:p").find((p) => styleOf(p) === "SourceCode")!;
    expect(code.getElementsByTagName("w:br")).toHaveLength(3);
    const runs = all(code, "w:t").map((t) => t.textContent);
    expect(runs).toContain("    ");
    expect(all(code, "w:color").length).toBeGreaterThan(0);
    for (const t of all(code, "w:t")) {
      if (/^\s|\s$/.test(t.textContent ?? "")) expect(t.getAttribute("xml:space")).toBe("preserve");
    }
  });

  it("tables have a repeated header row, grid and alignment", async () => {
    const { document } = await docxFor();
    const table = all(document, "w:tbl").find((t) => val(t.getElementsByTagName("w:tblStyle")[0]) === "MarkdownTable")!;
    const rows = all(table, "w:tr");
    expect(rows[0].getElementsByTagName("w:tblHeader")).toHaveLength(1);
    expect(rows[1].getElementsByTagName("w:tblHeader")).toHaveLength(0);
    const grid = all(table, "w:gridCol").map((g) => Number(g.getAttribute("w:w")));
    expect(grid).toHaveLength(3);
    const jc = all(rows[1], "w:jc").map((j) => val(j));
    expect(jc).toEqual(["center", "right"]);
    // Every cell ends with a paragraph.
    for (const tc of all(document, "w:tc")) expect(tc.lastElementChild?.tagName).toBe("w:p");
  });

  it("callouts are shaded boxes with a coloured title; quotes use the Quote style", async () => {
    const { document } = await docxFor();
    const fills = all(document, "w:shd").map((s) => s.getAttribute("w:fill"));
    expect(fills).toContain("EEF5FD");
    const quotes = all(document, "w:p").filter((p) => styleOf(p) === "Quote");
    expect(quotes).toHaveLength(2);
    const indents = quotes.map((p) => Number(p.getElementsByTagName("w:ind")[0]?.getAttribute("w:left")));
    expect(indents[1]).toBeGreaterThan(indents[0]);
  });

  it("math becomes Office Math; footnotes are real footnotes", async () => {
    const { document, xml } = await docxFor();
    expect(all(document, "m:oMath").length).toBe(4);
    expect(all(document, "m:oMathPara")).toHaveLength(2);
    const refs = all(document, "w:footnoteReference").map((r) => r.getAttribute("w:id"));
    expect(refs).toEqual(["1", "2"]);
    const notes = all(xml("word/footnotes.xml"), "w:footnote");
    expect(notes.map((n) => n.getAttribute("w:id"))).toEqual(["-1", "0", "1", "2"]);
    expect(notes[2].textContent).toContain("The first footnote");
    expect(notes[2].getElementsByTagName("w:footnoteRef")).toHaveLength(1);
  });

  it("images are embedded with unique ids and alt text; missing images degrade to alt text", async () => {
    const { document, files } = await docxFor();
    const docPr = all(document, "wp:docPr");
    expect(docPr.length).toBe(3);
    expect(new Set(docPr.map((d) => d.getAttribute("id"))).size).toBe(3);
    expect(docPr.map((d) => d.getAttribute("descr"))).toContain("A small PNG");
    // The PNG, plus one shared by the SVG image and the diagram (same bytes from the rasteriser double).
    expect(Object.keys(files).filter((f) => f.startsWith("word/media/"))).toHaveLength(2);
    expect(document.documentElement.textContent).toContain("[Missing image]");
    const extent = all(document, "wp:extent")[0];
    expect(Number(extent.getAttribute("cx"))).toBe(120 * 9525);
  });

  it("page setup follows the PDF options", async () => {
    const a4 = (await docxFor()).document.getElementsByTagName("w:pgSz")[0];
    expect([a4.getAttribute("w:w"), a4.getAttribute("w:h")]).toEqual(["11906", "16838"]);
    const letter = (await docxFor(undefined, { options: { pdf: { pageSize: "Letter", landscape: true } } })).document.getElementsByTagName("w:pgSz")[0];
    expect([letter.getAttribute("w:w"), letter.getAttribute("w:h"), letter.getAttribute("w:orient")]).toEqual(["15840", "12240", "landscape"]);
    expect(text((await docxFor()).files["word/footer1.xml"])).toContain(" PAGE ");
  });

  it("hostile content never breaks the XML", async () => {
    const hostile = [
      "# <script>alert(1)</script> ]]> &amp; \u0000\u0001\u0008\u000b\u000c\u001f\ufffe\uffff \ud800",
      "",
      '[x](javascript:alert(1)) [y](https://a.b/"><w:p>) <img src="x" onerror="alert(1)">',
      "",
      '<div><p>Raw <b>html</b> <svg><text>t</text></svg> <iframe src="x"></iframe></p></div>',
      "",
      "| a | <b>b</b> |\n|---|---|\n| <ul><li>x</li></ul> | ` ` |",
      "",
      "$\\href{javascript:x}{y} \\invalid$ $$\\frac{$$",
      "",
      "```\n<w:p></w:p> ]]> <!-- -->\n```",
      "",
      "[^a] [^a]",
      "",
      "[^a]: note [^a]",
    ].join("\n");
    const { files } = await docxFor(hostile, { title: "<\u0001>", author: "&\ud800", frontMatter: { title: "<\u0001>" } });
    for (const [name, bytes] of Object.entries(files)) {
      if (name.endsWith(".xml") || name.endsWith(".rels")) expect(() => parseXml(text(bytes)), name).not.toThrow();
    }
    expect(text(files["word/_rels/document.xml.rels"])).not.toContain("javascript:");
    expect(text(files["word/document.xml"])).not.toContain("<script");
  });

  it("an empty document is still a valid package", async () => {
    const bytes = await exportDocxWith(sampleContext("", { frontMatter: null, title: "Untitled" }), fakeDeps());
    const files = unzip(bytes);
    const body = parseXml(text(files["word/document.xml"])).getElementsByTagName("w:body")[0];
    expect(body.firstElementChild?.tagName).toBe("w:p");
    expect(body.lastElementChild?.tagName).toBe("w:sectPr");
  });
});
