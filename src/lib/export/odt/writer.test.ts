import { describe, expect, it } from "vitest";
import { all, documentFor, parseXml, text, unzip } from "../model/test-utils";
import { blocksFor } from "../model/test-utils";
import type { Block } from "../model/types";
import { mathmlDocument, odfText, writeOdt } from "./writer";

async function odtFor(markdown?: string, overrides = {}) {
  const bytes = writeOdt(await documentFor(markdown, overrides));
  const files = unzip(bytes);
  const xml = (name: string) => parseXml(text(files[name]));
  return { bytes, files, xml, content: xml("content.xml") };
}

const attr = (el: Element | undefined, name: string) => el?.getAttribute(name) ?? null;

describe("ODT package", () => {
  it("starts with an uncompressed mimetype entry", async () => {
    const { bytes } = await odtFor();
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(view.getUint32(0, true)).toBe(0x04034b50); // local file header
    expect(view.getUint16(8, true)).toBe(0); // method: stored
    const nameLength = view.getUint16(26, true);
    const extraLength = view.getUint16(28, true);
    expect(new TextDecoder().decode(bytes.subarray(30, 30 + nameLength))).toBe("mimetype");
    expect(extraLength).toBe(0);
    expect(new TextDecoder().decode(bytes.subarray(30 + nameLength, 30 + nameLength + 39))).toBe("application/vnd.oasis.opendocument.text");
  });

  it("manifest lists every part, all XML parts are well-formed", async () => {
    const { files, xml } = await odtFor();
    const entries = all(xml("META-INF/manifest.xml"), "manifest:file-entry").map((e) => attr(e, "manifest:full-path"));
    for (const name of Object.keys(files)) {
      if (name === "mimetype" || name === "META-INF/manifest.xml") continue;
      expect(entries, name).toContain(name);
    }
    expect(entries).toContain("/");
    for (const [name, bytes] of Object.entries(files)) {
      if (name.endsWith(".xml")) expect(() => parseXml(text(bytes)), name).not.toThrow();
    }
  });

  it("writes metadata and page setup", async () => {
    const { xml } = await odtFor(undefined, { options: { pdf: { pageSize: "Letter" } } });
    const meta = xml("meta.xml");
    expect(all(meta, "dc:title")[0].textContent).toBe('Quarterly Report <Draft> & "Notes"');
    expect(all(meta, "meta:initial-creator")[0].textContent).toBe("Ada Lovelace");
    const layout = all(xml("styles.xml"), "style:page-layout-properties")[0];
    expect(attr(layout, "fo:page-width")).toBe("21.590cm");
    expect(all(xml("styles.xml"), "text:page-number")).toHaveLength(1);
  });

  it("headings carry outline levels and bookmarks; internal links target them", async () => {
    const { content } = await odtFor();
    const h = all(content, "text:h");
    const intro = h.find((e) => e.textContent === "Introduction")!;
    expect(attr(intro, "text:outline-level")).toBe("1");
    expect(attr(intro, "text:style-name")).toBe("Heading_20_1");
    expect(attr(intro.getElementsByTagName("text:bookmark-start")[0], "text:name")).toBe("introduction");
    const link = all(content, "text:a").find((a) => a.textContent === "code section")!;
    expect(attr(link, "xlink:href")).toBe("#code_blocks");
    const external = all(content, "text:a").find((a) => a.textContent === "link to example")!;
    expect(attr(external, "xlink:href")).toBe("https://example.com/a%20b?q=1&r=2&x=%3Cy%3E");
  });

  it("lists: styles per top-level list, start values, nesting, task glyphs", async () => {
    const { content } = await odtFor();
    const lists = all(content, "text:list");
    expect(lists.every((l) => l.hasAttribute("text:style-name"))).toBe(true);
    expect(new Set(lists.map((l) => attr(l, "text:style-name"))).size).toBe(lists.length);
    expect(all(content, "text:list-item").some((i) => attr(i, "text:start-value") === "5")).toBe(true);
    const depth = (el: Element) => {
      let d = 0;
      for (let p = el.parentElement; p; p = p.parentElement) if (p.tagName === "text:list") d++;
      return d;
    };
    expect(Math.max(...lists.map(depth))).toBe(3);
    // A bullet sub-list under a numbered item keeps bullets: each list has its own style.
    const styleOf = (list: Element) => all(content, "text:list-style").find((s) => attr(s, "style:name") === attr(list, "text:style-name"))!;
    const two = all(content, "text:list-item").find((i) => i.firstElementChild?.textContent === "Two")!;
    expect(styleOf(two.parentElement!).getElementsByTagName("text:list-level-style-number")[0].getAttribute("style:num-format")).toBe("1");
    const nested = two.getElementsByTagName("text:list")[0];
    expect(styleOf(nested).getElementsByTagName("text:list-level-style-number")[1].getAttribute("style:num-format")).toBe("a");
    expect(content.documentElement.textContent).toContain("\u2612Done task"); // the space is a text:s element
  });

  it("tables have header rows, column widths and cell alignment", async () => {
    const { content } = await odtFor();
    const table = all(content, "table:table").find((t) => attr(t, "table:name") === "Table3")!;
    expect(table.getElementsByTagName("table:table-header-rows")).toHaveLength(1);
    expect(table.getElementsByTagName("table:table-column")).toHaveLength(3);
    expect(table.getElementsByTagName("table:table-row")).toHaveLength(3);
    for (const cell of all(content, "table:table-cell")) expect(cell.lastElementChild).not.toBeNull();
  });

  it("code keeps spaces and line breaks", async () => {
    const { content } = await odtFor();
    const code = all(content, "text:p").find((p) => (p.textContent ?? "").includes("A comment"))!;
    expect(code.getElementsByTagName("text:line-break")).toHaveLength(3);
    expect(code.getElementsByTagName("text:s").length).toBeGreaterThan(0);
  });

  it("math as embedded MathML formula objects; footnotes as text:note", async () => {
    const { content, files } = await odtFor();
    const objects = all(content, "draw:object");
    expect(objects).toHaveLength(4);
    for (const object of objects) {
      const dir = attr(object, "xlink:href")!.replace(/^\.\//, "");
      const math = parseXml(text(files[`${dir}/content.xml`]));
      expect(math.documentElement.localName).toBe("math");
      expect(math.documentElement.namespaceURI).toBe("http://www.w3.org/1998/Math/MathML");
    }
    const notes = all(content, "text:note");
    expect(notes).toHaveLength(2);
    expect(attr(notes[0], "text:note-class")).toBe("footnote");
    expect(notes[0].getElementsByTagName("text:note-body")[0].textContent).toContain("The first footnote");
  });

  it("images are embedded with size and alt text; TOC is a real index", async () => {
    const { content, files } = await odtFor();
    const frames = all(content, "draw:frame").filter((f) => f.getElementsByTagName("draw:image").length > 0);
    expect(frames).toHaveLength(3);
    expect(attr(frames[0], "svg:width")).toBe("3.175cm");
    const href = attr(frames[0].getElementsByTagName("draw:image")[0], "xlink:href")!;
    expect(files[href]).toBeDefined();
    expect(frames[0].getElementsByTagName("svg:desc")[0].textContent).toBe("A small PNG");
    const toc = all(content, "text:table-of-content")[0];
    expect(toc.getElementsByTagName("text:index-body")[0].textContent).toContain("Images and diagrams");
  });

  it("hostile content never breaks the XML", async () => {
    const hostile = "# <b>]]></b> \u0001\u000b\ud800 &amp;\n\n<svg><script>x</script></svg>\n\n`  a  `\n\n- | not | a |\n  |---|---|\n  | table | in list |\n\n- > [!NOTE]\n  > callout in list\n";
    const { files } = await odtFor(hostile, { title: "<\u0001>", author: "&", frontMatter: { title: "\u0002" } });
    for (const [name, bytes] of Object.entries(files)) {
      if (name.endsWith(".xml")) expect(() => parseXml(text(bytes)), name).not.toThrow();
    }
    // Tables are not allowed in list items: they degrade to paragraphs.
    const content = parseXml(text(files["content.xml"]));
    for (const item of all(content, "text:list-item")) expect(item.getElementsByTagName("table:table")).toHaveLength(0);
  });
});

describe("ODF helpers", () => {
  it("odfText keeps spaces, tabs and line breaks", () => {
    expect(odfText("a b")).toBe("a b");
    expect(odfText("a  b")).toBe("a <text:s/>b");
    expect(odfText("a    b")).toBe('a <text:s text:c="3"/>b');
    expect(odfText("  x")).toBe('<text:s text:c="2"/>x');
    expect(odfText("x ")).toBe("x<text:s/>");
    expect(odfText("a\tb\nc<&>")).toBe("a<text:tab/>b<text:line-break/>c&lt;&amp;&gt;");
  });

  it("MathML documents are standalone and LibreOffice friendly", async () => {
    const blocks = await blocksFor("$$\\hat{y} + \\overline{x}$$\n");
    const math = (blocks[0] as Extract<Block, { type: "math" }>).math;
    const doc = parseXml(mathmlDocument(math));
    expect(doc.documentElement.getAttribute("display")).toBe("block");
    expect(doc.getElementsByTagName("annotation")[0].textContent).toBe("\\hat{y} + \\overline{x}");
    for (const mover of Array.from(doc.getElementsByTagName("mover"))) expect(mover.hasAttribute("accent")).toBe(false);
    expect(doc.documentElement.textContent).toContain("\u02C6");
  });
});
