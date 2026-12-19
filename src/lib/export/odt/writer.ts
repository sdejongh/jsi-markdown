/** Document model -> OpenDocument Text package (ODT), zipped with fflate. */
import { zipSync, type Zippable } from "fflate";
import { plainText } from "../model/build";
import { BookmarkNames, checkboxGlyph, columnWidths, diagramAlt, imageFallback, normalizeHref } from "../model/layout";
import type { Block, CalloutKind, Inline, Marks, MathData, MathNode, OfficeDocument, ResolvedImage, TableCell, TocEntry } from "../model/types";
import { attr, esc, utf8, XML_DECL } from "../model/xml";
import { FONT_DECLS, formulaSettingsXml, manifestXml, metaXml, ODF_NS, stylesXml } from "./parts";

const MM_PER_PX = 25.4 / 96;
const LIST_STEP_CM = 0.635;

const CALLOUT_COLORS: Record<CalloutKind, { accent: string; fill: string }> = {
  note: { accent: "#0969da", fill: "#eef5fd" },
  tip: { accent: "#1a7f37", fill: "#eef8f0" },
  important: { accent: "#8250df", fill: "#f5f0fd" },
  warning: { accent: "#9a6700", fill: "#fdf8e8" },
  caution: { accent: "#cf222e", fill: "#fdf0f0" },
};

type ListKind = "bullet" | "ordered" | "task";

interface Ctx {
  /** Paragraph style for plain paragraphs. */
  style: string;
  /** Blockquote depth. */
  quote: number;
  /** Inside a text:list-item (no tables allowed). */
  inList: boolean;
  /** Inside a footnote body (no nested notes). */
  footnote: boolean;
  /** Available width (mm). */
  width: number;
}

/** Escape text for ODF: spaces that would collapse become `text:s`, tabs `text:tab`, newlines `text:line-break`. */
export function odfText(text: string): string {
  let out = "";
  let spaces = 0;
  let atStart = true;
  const flushSpaces = () => {
    if (spaces === 0) return;
    // The first space of a run is literal unless the run starts the chunk; the rest are text:s.
    if (atStart) out += spaces === 1 ? "<text:s/>" : `<text:s text:c="${spaces}"/>`;
    else out += spaces === 1 ? " " : ` <text:s${spaces - 1 > 1 ? ` text:c="${spaces - 1}"` : ""}/>`;
    spaces = 0;
  };
  for (const ch of text) {
    if (ch === " ") {
      spaces++;
      continue;
    }
    flushSpaces();
    atStart = false;
    if (ch === "\t") out += "<text:tab/>";
    else if (ch === "\n") {
      out += "<text:line-break/>";
      atStart = true;
    } else out += esc(ch);
  }
  if (spaces > 0) {
    // Trailing spaces would be dropped at the end of a paragraph: keep them all explicit.
    out += spaces === 1 ? "<text:s/>" : `<text:s text:c="${spaces}"/>`;
  }
  return out;
}

/** Left margin (mm) of a blockquote at a nesting depth. */
function quoteMargin(depth: number): number {
  return 5 + (depth - 1) * 6;
}

function mm(value: number): string {
  return `${(value / 10).toFixed(3)}cm`;
}

/** Accent characters LibreOffice's MathML import draws (spacing forms instead of ASCII). */
const ODF_ACCENTS: Record<string, string> = { "^": "\u02C6", "~": "\u02DC", "\u203E": "\u00AF", "\u2015": "\u00AF", "_": "\u00AF" };

/** Serialise a MathML tree (from KaTeX) as a standalone MathML document. */
export function mathmlDocument(math: MathData): string {
  const node = (n: MathNode, parent?: MathNode): string => {
    const name = /^[a-z][a-z0-9]*$/.test(n.tag) ? n.tag : "mrow";
    // LibreOffice ignores the accent row of `<mover accent="true">`: drop the flag and use spacing accents.
    const underOver = name === "mover" || name === "munder";
    let attributes = "";
    for (const [key, value] of Object.entries(n.attrs)) {
      if (underOver && (key === "accent" || key === "accentunder")) continue;
      if (/^[a-zA-Z][\w-]*$/.test(key)) attributes += ` ${key}="${attr(value)}"`;
    }
    let text = n.text;
    if (text !== undefined && name === "mo" && parent && (parent.tag === "mover" || parent.tag === "munder") && parent.children[0] !== n) {
      text = ODF_ACCENTS[text.trim()] ?? text;
    }
    const content = text !== undefined ? esc(text) : n.children.map((c) => node(c, n)).join("");
    return content === "" ? `<${name}${attributes}/>` : `<${name}${attributes}>${content}</${name}>`;
  };
  return (
    `${XML_DECL}<math xmlns="http://www.w3.org/1998/Math/MathML" display="${math.display ? "block" : "inline"}">` +
    `<semantics>${node(math.mathml!)}<annotation encoding="application/x-tex">${esc(math.tex)}</annotation></semantics></math>`
  );
}

export class OdtWriter {
  private readonly doc: OfficeDocument;
  private readonly textWidth: number;
  private readonly textHeight: number;
  private readonly bookmarks = new BookmarkNames(80);
  private readonly autoStyles: string[] = [];
  private readonly styleKeys = new Map<string, string>();
  private readonly files: Zippable = {};
  private readonly manifest: { path: string; type: string }[] = [];
  private readonly media = new Map<Uint8Array, string>();
  private counters = { frame: 0, table: 0, note: 0, formula: 0, list: 0, image: 0 };

  constructor(doc: OfficeDocument) {
    this.doc = doc;
    const page = doc.page;
    this.textWidth = page.widthMm - page.marginLeftMm - page.marginRightMm;
    this.textHeight = page.heightMm - page.marginTopMm - page.marginBottomMm;
  }

  write(): Uint8Array {
    this.registerHeadings(this.doc.blocks);
    const ctx: Ctx = { style: "Text_20_body", quote: 0, inList: false, footnote: false, width: this.textWidth };
    const body = this.titleBlock() + this.blocks(this.doc.blocks, ctx);
    const content =
      `${XML_DECL}<office:document-content ${ODF_NS} office:version="1.3">${FONT_DECLS}` +
      `<office:automatic-styles>${this.autoStyles.join("")}</office:automatic-styles>` +
      `<office:body><office:text>${body || '<text:p text:style-name="Text_20_body"/>'}</office:text></office:body></office:document-content>`;

    // `mimetype` must be the first entry, stored uncompressed (ODF 1.3 part 2, 3.3).
    const files: Zippable = { mimetype: [utf8("application/vnd.oasis.opendocument.text"), { level: 0 }] };
    files["content.xml"] = utf8(content);
    files["styles.xml"] = utf8(stylesXml(this.doc.meta, this.doc.page));
    files["meta.xml"] = utf8(metaXml(this.doc.meta));
    Object.assign(files, this.files);
    files["META-INF/manifest.xml"] = utf8(
      manifestXml([
        { path: "content.xml", type: "text/xml" },
        { path: "styles.xml", type: "text/xml" },
        { path: "meta.xml", type: "text/xml" },
        ...this.manifest,
      ]),
    );
    return zipSync(files, { level: 6 });
  }

  // --- Styles -------------------------------------------------------------------

  private autoStyle(key: string, make: (name: string) => string, prefix: string): string {
    let name = this.styleKeys.get(key);
    if (!name) {
      name = `${prefix}${this.styleKeys.size + 1}`;
      this.styleKeys.set(key, name);
      this.autoStyles.push(make(name));
    }
    return name;
  }

  private textStyle(marks: Marks, link = false): string | null {
    const parent = marks.kbd ? "Keyboard" : marks.code ? "Source_20_Text" : null;
    let props = "";
    if (marks.bold) props += ' fo:font-weight="bold" style:font-weight-asian="bold" style:font-weight-complex="bold"';
    if (marks.italic) props += ' fo:font-style="italic" style:font-style-asian="italic" style:font-style-complex="italic"';
    if (marks.strike) props += ' style:text-line-through-style="solid" style:text-line-through-type="single"';
    if (marks.underline && !link) props += ' style:text-underline-style="solid" style:text-underline-width="auto" style:text-underline-color="font-color"';
    if (marks.sup) props += ' style:text-position="super 58%"';
    else if (marks.sub) props += ' style:text-position="sub 58%"';
    if (marks.mark) props += ' fo:background-color="#fff3a3"';
    if (marks.color) props += ` fo:color="#${marks.color.toLowerCase()}"`;
    if (!parent && !props) return null;
    return this.autoStyle(
      `T|${parent}|${props}`,
      (name) =>
        `<style:style style:name="${name}" style:family="text"${parent ? ` style:parent-style-name="${parent}"` : ""}>` +
        `<style:text-properties${props}/></style:style>`,
      "T",
    );
  }

  private paragraphStyle(parent: string, props: { align?: string | null; marginLeft?: number; keepTogether?: boolean }): string {
    let pp = "";
    if (props.align) pp += ` fo:text-align="${props.align === "left" ? "start" : props.align === "right" ? "end" : "center"}"`;
    if (props.marginLeft !== undefined) pp += ` fo:margin-left="${mm(props.marginLeft)}"`;
    if (props.keepTogether) pp += ' fo:keep-together="always"';
    if (!pp) return parent;
    return this.autoStyle(
      `P|${parent}|${pp}`,
      (name) => `<style:style style:name="${name}" style:family="paragraph" style:parent-style-name="${parent}"><style:paragraph-properties${pp}/></style:style>`,
      "P",
    );
  }

  /** Paragraph style for a context (quotes are nested with growing indentation). */
  private ctxStyle(ctx: Ctx, base?: string, align?: string | null): string {
    if (ctx.quote > 0) {
      // Inside a list the list style owns the indentation: use a quote style without margins or border.
      if (ctx.inList) return this.paragraphStyle("Quotation_20_List", { align });
      return this.paragraphStyle("Quotations", { marginLeft: quoteMargin(ctx.quote), align });
    }
    return this.paragraphStyle(base ?? ctx.style, { align });
  }

  // --- Structure ------------------------------------------------------------------

  private registerHeadings(blocks: Block[]): void {
    for (const block of blocks) {
      if (block.type === "heading" && block.id) this.bookmarks.name(block.id);
      else if (block.type === "quote" || block.type === "callout") this.registerHeadings(block.blocks);
      else if (block.type === "list") for (const item of block.items) this.registerHeadings(item.blocks);
      else if (block.type === "deflist") for (const item of block.items) for (const def of item.definitions) this.registerHeadings(def);
    }
  }

  private titleBlock(): string {
    const meta = this.doc.meta;
    if (!meta.titleBlock) return "";
    let xml = `<text:p text:style-name="Title">${odfText(meta.title)}</text:p>`;
    if (meta.subtitle) xml += `<text:p text:style-name="Subtitle">${odfText(meta.subtitle)}</text:p>`;
    if (meta.author) xml += `<text:p text:style-name="${meta.date ? "Author" : "Date"}">${odfText(meta.author)}</text:p>`;
    if (meta.date) xml += `<text:p text:style-name="Date">${odfText(meta.date)}</text:p>`;
    return xml;
  }

  private blocks(blocks: Block[], ctx: Ctx): string {
    return blocks.map((block) => this.block(block, ctx)).join("");
  }

  private block(block: Block, ctx: Ctx): string {
    switch (block.type) {
      case "heading": {
        const level = Math.min(6, Math.max(1, block.level));
        const name = block.id ? this.bookmarks.name(block.id) : null;
        const start = name ? `<text:bookmark-start text:name="${attr(name)}"/>` : "";
        const end = name ? `<text:bookmark-end text:name="${attr(name)}"/>` : "";
        return `<text:h text:style-name="Heading_20_${level}" text:outline-level="${level}">${start}${this.inlines(block.inlines, ctx)}${end}</text:h>`;
      }
      case "paragraph": {
        const figure = block.align === "center" && block.inlines.every((i) => i.type === "image");
        const style = figure && ctx.quote === 0 ? "Figure" : this.ctxStyle(ctx, undefined, block.align);
        return `<text:p text:style-name="${style}">${this.inlines(block.inlines, ctx)}</text:p>`;
      }
      case "list":
        return this.list(block, ctx);
      case "deflist":
        return block.items
          .map(
            (item) =>
              `<text:p text:style-name="${this.ctxStyle(ctx, "Definition_20_Term")}">${this.inlines(item.term, ctx)}</text:p>` +
              item.definitions.map((def) => this.blocks(def, { ...ctx, style: "Definition", width: ctx.width - 10 })).join(""),
          )
          .join("");
      case "quote":
        return this.blocks(block.blocks, { ...ctx, quote: ctx.quote + 1, width: ctx.width - 6 });
      case "callout":
        return ctx.inList ? this.calloutInline(block, ctx) : this.callout(block, ctx);
      case "code":
        return this.code(block.lines, ctx);
      case "table":
        return ctx.inList ? this.tableInline(block.rows, ctx) : this.table(block, ctx);
      case "math":
        return this.displayMath(block.math, ctx);
      case "diagram":
        if (block.resolved) {
          return `<text:p text:style-name="${ctx.quote > 0 ? this.ctxStyle(ctx, undefined, "center") : "Figure"}">${this.image(block.resolved, diagramAlt(block.source), ctx)}</text:p>`;
        }
        return this.code(
          block.source
            .replace(/\n$/, "")
            .split("\n")
            .map((line): Inline[] => (line ? [{ type: "text", text: line, marks: {} }] : [])),
          ctx,
        );
      case "hr":
        return '<text:p text:style-name="Horizontal_20_Line"/>';
      case "toc":
        return ctx.inList || ctx.footnote ? "" : this.toc(block.entries);
      default:
        return "";
    }
  }

  /**
   * Every `text:list` (nested ones included) gets its own list style, so that a
   * bullet sub-list next to a numbered one keeps its markers and each list
   * restarts its numbering. All levels share the list's kind.
   */
  private listStyle(block: Extract<Block, { type: "list" }>, offsetMm: number): string {
    const kind: ListKind = block.items.some((i) => i.checked !== null) ? "task" : block.ordered ? "ordered" : "bullet";
    const name = `L${++this.counters.list}`;
    const bullets = ["•", "◦", "▪"];
    const formats = ["1", "a", "i"];
    let levels = "";
    for (let i = 0; i < 10; i++) {
      const left = (i + 1) * LIST_STEP_CM + offsetMm / 10;
      const geometry =
        '<style:list-level-properties text:list-level-position-and-space-mode="label-alignment">' +
        `<style:list-level-label-alignment text:label-followed-by="listtab" text:list-tab-stop-position="${left.toFixed(3)}cm" ` +
        `fo:text-indent="-${LIST_STEP_CM}cm" fo:margin-left="${left.toFixed(3)}cm"/></style:list-level-properties>`;
      if (kind === "bullet") {
        levels += `<text:list-level-style-bullet text:level="${i + 1}" text:bullet-char="${bullets[i % 3]}">${geometry}</text:list-level-style-bullet>`;
      } else if (kind === "ordered") {
        levels += `<text:list-level-style-number text:level="${i + 1}" style:num-suffix="." style:num-format="${formats[i % 3]}">${geometry}</text:list-level-style-number>`;
      } else {
        // Task lists: no label; the check box glyph starts the text at the level's indentation.
        const plain =
          '<style:list-level-properties text:list-level-position-and-space-mode="label-alignment">' +
          `<style:list-level-label-alignment text:label-followed-by="nothing" fo:text-indent="0cm" fo:margin-left="${(left - LIST_STEP_CM).toFixed(3)}cm"/></style:list-level-properties>`;
        levels += `<text:list-level-style-number text:level="${i + 1}" style:num-format="">${plain}</text:list-level-style-number>`;
      }
    }
    this.autoStyles.push(`<text:list-style style:name="${name}">${levels}</text:list-style>`);
    return name;
  }

  private list(block: Extract<Block, { type: "list" }>, ctx: Ctx): string {
    // List indentation replaces the paragraph's: lists inside quotes carry the quote's offset.
    const style = ` text:style-name="${this.listStyle(block, ctx.quote > 0 ? quoteMargin(ctx.quote) : 0)}"`;
    const inner: Ctx = { ...ctx, inList: true, style: ctx.footnote ? "Footnote" : "List_20_Paragraph", width: ctx.width - LIST_STEP_CM * 10 /* cm -> mm */ };
    const items = block.items
      .map((item, index) => {
        const start = index === 0 && block.ordered && block.start !== 1 ? ` text:start-value="${Math.max(0, block.start)}"` : "";
        const glyph = item.checked === null ? "" : `${checkboxGlyph(item.checked)} `;
        let blocks = item.blocks;
        let first = "";
        if (glyph) {
          const head = blocks[0];
          if (head && head.type === "paragraph") {
            first = `<text:p text:style-name="${this.ctxStyle(inner)}">${odfText(glyph)}${this.inlines(head.inlines, inner)}</text:p>`;
            blocks = blocks.slice(1);
          } else {
            first = `<text:p text:style-name="${this.ctxStyle(inner)}">${odfText(glyph)}</text:p>`;
          }
        }
        const content = first + this.blocks(blocks, inner);
        return `<text:list-item${start}>${content || `<text:p text:style-name="${this.ctxStyle(inner)}"/>`}</text:list-item>`;
      })
      .join("");
    return `<text:list${style}>${items}</text:list>`;
  }

  private code(lines: Inline[][], ctx: Ctx): string {
    const content = lines
      .map(
        (line, i) =>
          (i > 0 ? "<text:line-break/>" : "") +
          line.map((inline) => (inline.type === "text" ? this.span(inline.text, { ...inline.marks, code: false }) : "")).join(""),
      )
      .join("");
    const style = this.paragraphStyle("Preformatted_20_Text", {
      keepTogether: lines.length <= 40,
      marginLeft: ctx.quote > 0 ? quoteMargin(ctx.quote) + 3 : undefined,
    });
    return `<text:p text:style-name="${style}">${content}</text:p>`;
  }

  private callout(block: Extract<Block, { type: "callout" }>, ctx: Ctx): string {
    const colors = CALLOUT_COLORS[block.kind];
    const n = ++this.counters.table;
    const tableStyle = this.autoStyle(
      `callout-table|${ctx.width.toFixed(1)}`,
      (name) =>
        `<style:style style:name="${name}" style:family="table"><style:table-properties style:width="${mm(ctx.width)}" table:align="margins" fo:margin-top="0.1cm" fo:margin-bottom="0.3cm"/></style:style>`,
      "Tb",
    );
    const cellStyle = this.autoStyle(
      `callout-cell|${block.kind}`,
      (name) =>
        `<style:style style:name="${name}" style:family="table-cell"><style:table-cell-properties fo:background-color="${colors.fill}" ` +
        `fo:padding-left="0.35cm" fo:padding-right="0.35cm" fo:padding-top="0.15cm" fo:padding-bottom="0.1cm" fo:border-left="2.25pt solid ${colors.accent}" fo:border-right="none" fo:border-top="none" fo:border-bottom="none"/></style:style>`,
      "Tc",
    );
    const inner: Ctx = { style: "Text_20_body", quote: 0, inList: false, footnote: ctx.footnote, width: ctx.width - 7 };
    const titleStyle = this.autoStyle(
      `callout-title|${block.kind}`,
      (name) =>
        `<style:style style:name="${name}" style:family="paragraph" style:parent-style-name="Callout_20_Title"><style:text-properties fo:color="${colors.accent}"/></style:style>`,
      "P",
    );
    const content = this.blocks(block.blocks, inner);
    return (
      `<table:table table:name="Callout${n}" table:style-name="${tableStyle}"><table:table-column/>` +
      `<table:table-row><table:table-cell table:style-name="${cellStyle}" office:value-type="string">` +
      `<text:p text:style-name="${titleStyle}">${this.inlines(block.title, inner)}</text:p>${content}</table:table-cell></table:table-row></table:table>`
    );
  }

  /** A callout inside a list item (tables are not allowed there): title + content paragraphs. */
  private calloutInline(block: Extract<Block, { type: "callout" }>, ctx: Ctx): string {
    return `<text:p text:style-name="${this.ctxStyle(ctx)}">${this.inlines(block.title, ctx, { bold: true })}</text:p>${this.blocks(block.blocks, ctx)}`;
  }

  /** A table inside a list item (not allowed by ODF): one paragraph per row, cells separated by tabs. */
  private tableInline(rows: TableCell[][], ctx: Ctx): string {
    return rows
      .map(
        (row) =>
          `<text:p text:style-name="${this.ctxStyle(ctx)}">${row
            .map((cell) => this.inlines(cell.inlines, ctx, cell.header ? { bold: true } : {}))
            .join("<text:tab/>")}</text:p>`,
      )
      .join("");
  }

  private table(block: Extract<Block, { type: "table" }>, ctx: Ctx): string {
    if (block.rows.length === 0) return "";
    const n = ++this.counters.table;
    const name = `Table${n}`;
    const indent = ctx.quote > 0 ? quoteMargin(ctx.quote) : 0;
    const width = ctx.width;
    const widths = columnWidths(
      block.rows.map((row) => row.map((cell) => plainText(cell.inlines))),
      block.columns.length,
      Math.round(width * 100),
      1100,
    ).map((w) => w / 100);
    this.autoStyles.push(
      `<style:style style:name="${name}" style:family="table"><style:table-properties style:width="${mm(width)}" ` +
        `${indent > 0 ? `fo:margin-left="${mm(indent)}" table:align="left"` : 'table:align="margins"'} fo:margin-top="0.1cm" fo:margin-bottom="0.3cm"/></style:style>`,
    );
    const columns = widths
      .map((w, i) => {
        this.autoStyles.push(
          `<style:style style:name="${name}.C${i + 1}" style:family="table-column"><style:table-column-properties style:column-width="${mm(w)}"/></style:style>`,
        );
        return `<table:table-column table:style-name="${name}.C${i + 1}"/>`;
      })
      .join("");
    const cellBody = this.autoStyle(
      "cell-body",
      (s) =>
        `<style:style style:name="${s}" style:family="table-cell"><style:table-cell-properties fo:padding-left="0.15cm" fo:padding-right="0.15cm" fo:padding-top="0.08cm" fo:padding-bottom="0.08cm" fo:border="0.5pt solid #bfc5cc"/></style:style>`,
      "Tc",
    );
    const cellHead = this.autoStyle(
      "cell-head",
      (s) =>
        `<style:style style:name="${s}" style:family="table-cell"><style:table-cell-properties fo:background-color="#f3f4f6" fo:padding-left="0.15cm" fo:padding-right="0.15cm" fo:padding-top="0.08cm" fo:padding-bottom="0.08cm" fo:border="0.5pt solid #bfc5cc"/></style:style>`,
      "Tc",
    );
    const row = (cells: TableCell[], header: boolean) =>
      "<table:table-row>" +
      cells
        .map((cell, c) => {
          const align = cell.align ?? block.columns[c];
          const pStyle = this.paragraphStyle(header ? "Table_20_Heading" : "Table_20_Contents", { align: align === "left" ? null : align });
          const cellCtx: Ctx = { style: pStyle, quote: 0, inList: false, footnote: ctx.footnote, width: widths[c] - 3 };
          return (
            `<table:table-cell table:style-name="${header ? cellHead : cellBody}" office:value-type="string">` +
            `<text:p text:style-name="${pStyle}">${this.inlines(cell.inlines, cellCtx)}</text:p></table:table-cell>`
          );
        })
        .join("") +
      "</table:table-row>";
    const head = block.rows.slice(0, block.headerRows);
    const bodyRows = block.rows.slice(block.headerRows);
    return (
      `<table:table table:name="${name}" table:style-name="${name}">${columns}` +
      (head.length > 0 ? `<table:table-header-rows>${head.map((r) => row(r, true)).join("")}</table:table-header-rows>` : "") +
      bodyRows.map((r) => row(r, false)).join("") +
      "</table:table>"
    );
  }

  private formula(math: MathData): string | null {
    if (!math.mathml) return null;
    const n = ++this.counters.formula;
    const dir = `Formula-${n}`;
    this.files[`${dir}/content.xml`] = utf8(mathmlDocument(math));
    this.files[`${dir}/settings.xml`] = utf8(formulaSettingsXml(!math.display));
    this.manifest.push(
      { path: `${dir}/`, type: "application/vnd.oasis.opendocument.formula" },
      { path: `${dir}/content.xml`, type: "text/xml" },
      { path: `${dir}/settings.xml`, type: "text/xml" },
    );
    const style = this.autoStyle(
      "formula-frame",
      (s) =>
        `<style:style style:name="${s}" style:family="graphic" style:parent-style-name="Formula"><style:graphic-properties style:vertical-pos="middle" style:vertical-rel="text"/></style:style>`,
      "fr",
    );
    return (
      `<draw:frame draw:style-name="${style}" draw:name="Formula ${n}" text:anchor-type="as-char" draw:z-index="${n}">` +
      `<draw:object xlink:href="./${dir}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/>` +
      `<svg:desc>${esc(math.tex)}</svg:desc></draw:frame>`
    );
  }

  private displayMath(math: MathData, ctx: Ctx): string {
    const frame = this.formula(math);
    const style = ctx.quote > 0 ? this.ctxStyle(ctx, undefined, "center") : "Formula_20_Block";
    return `<text:p text:style-name="${style}">${frame ?? this.span(math.tex, { code: true })}</text:p>`;
  }

  private toc(entries: TocEntry[]): string {
    const templates = [1, 2, 3]
      .map(
        (level) =>
          `<text:table-of-content-entry-template text:outline-level="${level}" text:style-name="Contents_20_${level}">` +
          '<text:index-entry-link-start text:style-name="Index_20_Link"/><text:index-entry-chapter/><text:index-entry-text/>' +
          '<text:index-entry-tab-stop style:type="right" style:leader-char="."/><text:index-entry-page-number/>' +
          '<text:index-entry-link-end/></text:table-of-content-entry-template>',
      )
      .join("");
    const minLevel = entries.length > 0 ? Math.min(...entries.map((e) => e.level)) : 1;
    const body = entries
      .filter((e) => e.level - minLevel < 3)
      .map((entry) => {
        const level = entry.level - minLevel + 1;
        const anchor = entry.id ? this.bookmarks.lookup(entry.id) : null;
        const text = odfText(entry.text);
        const content = anchor
          ? `<text:a xlink:type="simple" xlink:href="#${attr(anchor)}" text:style-name="Index_20_Link" text:visited-style-name="Index_20_Link">${text}</text:a>`
          : text;
        return `<text:p text:style-name="Contents_20_${level}">${content}</text:p>`;
      })
      .join("");
    return (
      '<text:table-of-content text:protected="true" text:name="Table of Contents1">' +
      `<text:table-of-content-source text:outline-level="3" text:use-index-marks="false">` +
      `<text:index-title-template text:style-name="Contents_20_Heading"/>${templates}</text:table-of-content-source>` +
      `<text:index-body>${body || '<text:p text:style-name="Contents_20_1"/>'}</text:index-body></text:table-of-content>`
    );
  }

  // --- Inlines ----------------------------------------------------------------------

  private span(text: string, marks: Marks, link = false): string {
    if (text === "") return "";
    const style = this.textStyle(marks, link);
    const content = odfText(text);
    return style ? `<text:span text:style-name="${style}">${content}</text:span>` : content;
  }

  private inlines(inlines: Inline[], ctx: Ctx, extra: Marks = {}, link = false): string {
    let xml = "";
    for (const inline of inlines) {
      switch (inline.type) {
        case "text":
          xml += this.span(inline.text, { ...extra, ...inline.marks }, link);
          break;
        case "break":
          xml += "<text:line-break/>";
          break;
        case "tab":
          xml += "<text:tab/>";
          break;
        case "checkbox":
          xml += odfText(checkboxGlyph(inline.checked));
          break;
        case "link":
          xml += this.link(inline.href, inline.children, ctx, extra);
          break;
        case "image":
          xml += inline.resolved
            ? this.image(inline.resolved, inline.alt || inline.title, ctx)
            : this.span(imageFallback(inline), { ...extra, italic: true, color: "6a737d" });
          break;
        case "math": {
          const frame = this.formula(inline.math);
          xml += frame ?? this.span(inline.math.tex, { ...extra, code: true });
          break;
        }
        case "footnote":
          xml += this.footnote(inline.blocks, ctx);
          break;
        default:
          break;
      }
    }
    return xml;
  }

  private link(href: string, children: Inline[], ctx: Ctx, extra: Marks): string {
    let target: string | null;
    if (href.startsWith("#")) {
      let fragment = href.slice(1);
      try {
        fragment = decodeURIComponent(fragment);
      } catch {
        // keep as written
      }
      const anchor = this.bookmarks.lookup(fragment);
      target = anchor ? `#${anchor}` : null;
    } else {
      target = normalizeHref(href);
    }
    const content = this.inlines(children, ctx, extra, target !== null);
    if (target === null) return content;
    return `<text:a xlink:type="simple" xlink:href="${attr(target)}" text:style-name="Internet_20_link" text:visited-style-name="Visited_20_Internet_20_Link">${content}</text:a>`;
  }

  private footnote(blocks: Block[], ctx: Ctx): string {
    if (ctx.footnote) {
      const text = blocks.map((b) => (b.type === "paragraph" ? plainText(b.inlines) : "")).join(" ").trim();
      return text ? odfText(` (${text})`) : "";
    }
    const n = ++this.counters.note;
    const noteCtx: Ctx = { style: "Footnote", quote: 0, inList: false, footnote: true, width: this.textWidth };
    const body = this.blocks(blocks, noteCtx) || '<text:p text:style-name="Footnote"/>';
    return (
      `<text:note text:id="ftn${n}" text:note-class="footnote"><text:note-citation>${n}</text:note-citation>` +
      `<text:note-body>${body}</text:note-body></text:note>`
    );
  }

  private image(image: ResolvedImage, alt: string, ctx: Ctx): string {
    let path = this.media.get(image.bytes);
    if (!path) {
      const ext = image.mime === "image/png" ? "png" : image.mime === "image/gif" ? "gif" : "jpg";
      path = `Pictures/image${++this.counters.image}.${ext}`;
      this.media.set(image.bytes, path);
      this.files[path] = [image.bytes, { level: 0 }];
      this.manifest.push({ path, type: image.mime });
    }
    const maxWidth = Math.max(20, ctx.width);
    const maxHeight = this.textHeight * 0.85;
    let width = image.width * MM_PER_PX;
    let height = image.height * MM_PER_PX;
    const scale = Math.min(1, maxWidth / width, maxHeight / height);
    width *= scale;
    height *= scale;
    const n = ++this.counters.frame;
    const style = this.autoStyle(
      "image-frame",
      (s) =>
        `<style:style style:name="${s}" style:family="graphic" style:parent-style-name="Graphics"><style:graphic-properties style:vertical-pos="top" style:vertical-rel="baseline"/></style:style>`,
      "fr",
    );
    return (
      `<draw:frame draw:style-name="${style}" draw:name="Image${n}" text:anchor-type="as-char" svg:width="${mm(width)}" svg:height="${mm(height)}" draw:z-index="0">` +
      `<draw:image xlink:href="${attr(path)}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad" draw:mime-type="${image.mime}"/>` +
      (alt ? `<svg:title>${esc(alt)}</svg:title><svg:desc>${esc(alt)}</svg:desc>` : "") +
      "</draw:frame>"
    );
  }
}

/** Serialise a resolved document model to ODT bytes. */
export function writeOdt(doc: OfficeDocument): Uint8Array {
  return new OdtWriter(doc).write();
}
