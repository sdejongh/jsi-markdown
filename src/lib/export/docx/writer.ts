/** Document model -> WordprocessingML package (DOCX). Hand-written OOXML zipped with fflate. */
import { zipSync, type Zippable } from "fflate";
import { plainText } from "../model/build";
import { BookmarkNames, checkboxGlyph, columnWidths, diagramAlt, imageFallback, normalizeHref } from "../model/layout";
import type { Alignment, Block, CalloutKind, Inline, ListItem, Marks, MathData, OfficeDocument, ResolvedImage, TocEntry } from "../model/types";
import { attr, esc, utf8, XML_DECL } from "../model/xml";
import { mathmlToOmml } from "./omml";
import {
  ABSTRACT_BULLET,
  ABSTRACT_ORDERED,
  appXml,
  contentTypesXml,
  coreXml,
  footerXml,
  footnotesXml,
  LIST_INDENT,
  NS,
  numberingXml,
  REL,
  relsXml,
  settingsXml,
  stylesXml,
  type Relationship,
} from "./parts";

const TWIPS_PER_MM = 1440 / 25.4;
const EMU_PER_PX = 9525;
const EMU_PER_TWIP = 635;

const CALLOUT_COLORS: Record<CalloutKind, { accent: string; fill: string }> = {
  note: { accent: "0969DA", fill: "EEF5FD" },
  tip: { accent: "1A7F37", fill: "EEF8F0" },
  important: { accent: "8250DF", fill: "F5F0FD" },
  warning: { accent: "9A6700", fill: "FDF8E8" },
  caution: { accent: "CF222E", fill: "FDF0F0" },
};

/** Where blocks are being written. */
interface Ctx {
  /** Extra left indentation (twips), from enclosing quotes / list items. */
  indent: number;
  /** Available width for content (twips). */
  width: number;
  /** Paragraph style for plain paragraphs. */
  style: string | null;
  /** Inside a footnote (no nested footnotes). */
  footnote: boolean;
  /** Blockquote depth. */
  quote: number;
  /** List nesting depth (0 = not in a list). */
  listDepth: number;
}

interface Part {
  rels: Relationship[];
  nextRel: number;
}

interface PPr {
  style?: string | null;
  keepNext?: boolean;
  keepLines?: boolean;
  numId?: number;
  ilvl?: number;
  border?: string;
  shading?: string;
  spacingBefore?: number;
  spacingAfter?: number;
  indLeft?: number;
  indHanging?: number;
  jc?: "left" | "center" | "right" | "both";
}

function pPrXml(p: PPr): string {
  let xml = "";
  if (p.style) xml += `<w:pStyle w:val="${attr(p.style)}"/>`;
  if (p.keepNext) xml += "<w:keepNext/>";
  if (p.keepLines) xml += "<w:keepLines/>";
  if (p.numId !== undefined) xml += `<w:numPr><w:ilvl w:val="${p.ilvl ?? 0}"/><w:numId w:val="${p.numId}"/></w:numPr>`;
  if (p.border) xml += `<w:pBdr>${p.border}</w:pBdr>`;
  if (p.shading) xml += `<w:shd w:val="clear" w:color="auto" w:fill="${p.shading}"/>`;
  if (p.spacingBefore !== undefined || p.spacingAfter !== undefined) {
    xml += `<w:spacing${p.spacingBefore !== undefined ? ` w:before="${p.spacingBefore}"` : ""}${p.spacingAfter !== undefined ? ` w:after="${p.spacingAfter}"` : ""}/>`;
  }
  if (p.indLeft !== undefined || p.indHanging !== undefined) {
    xml += `<w:ind${p.indLeft !== undefined ? ` w:left="${Math.round(p.indLeft)}"` : ""}${p.indHanging !== undefined ? ` w:hanging="${Math.round(p.indHanging)}"` : ""}/>`;
  }
  if (p.jc) xml += `<w:jc w:val="${p.jc}"/>`;
  return xml ? `<w:pPr>${xml}</w:pPr>` : "";
}

function rPrXml(marks: Marks, extra: { style?: string; color?: string } = {}): string {
  let xml = "";
  const style = marks.kbd ? "Keyboard" : marks.code ? "VerbatimChar" : extra.style;
  if (style) xml += `<w:rStyle w:val="${style}"/>`;
  if (marks.bold) xml += "<w:b/><w:bCs/>";
  if (marks.italic) xml += "<w:i/><w:iCs/>";
  if (marks.strike) xml += "<w:strike/>";
  const color = marks.color ?? extra.color;
  if (color) xml += `<w:color w:val="${color}"/>`;
  if (marks.mark) xml += '<w:highlight w:val="yellow"/>';
  if (marks.underline) xml += '<w:u w:val="single"/>';
  if (marks.sup) xml += '<w:vertAlign w:val="superscript"/>';
  else if (marks.sub) xml += '<w:vertAlign w:val="subscript"/>';
  return xml ? `<w:rPr>${xml}</w:rPr>` : "";
}

/** `w:t` / `w:tab` sequence for a text (tabs become `w:tab`). */
function textContent(text: string): string {
  return text
    .split("\t")
    .map((part, i) => (i > 0 ? "<w:tab/>" : "") + (part ? `<w:t xml:space="preserve">${esc(part)}</w:t>` : ""))
    .join("");
}

function textRun(text: string, marks: Marks, extra: { style?: string; color?: string } = {}): string {
  const content = textContent(text);
  return content ? `<w:r>${rPrXml(marks, extra)}${content}</w:r>` : "";
}

const BORDER = (side: string, size: number, color: string, space = 4) =>
  `<w:${side} w:val="single" w:sz="${size}" w:space="${space}" w:color="${color}"/>`;

export class DocxWriter {
  private readonly doc: OfficeDocument;
  private readonly textWidth: number;
  private readonly textHeight: number;
  private readonly bookmarks = new BookmarkNames(40);
  private bookmarkId = 0;
  private docPrId = 0;
  private readonly media: { name: string; bytes: Uint8Array; image: ResolvedImage }[] = [];
  private readonly extensions = new Set<string>();
  private readonly nums: { numId: number; abstractId: number; level: number; start: number | null }[] = [];
  private readonly footnotes: string[] = [];
  private readonly documentPart: Part = { rels: [], nextRel: 1 };
  private readonly footnotesPart: Part = { rels: [], nextRel: 1 };
  private part: Part = this.documentPart;

  constructor(doc: OfficeDocument) {
    this.doc = doc;
    const page = doc.page;
    this.textWidth = Math.round((page.widthMm - page.marginLeftMm - page.marginRightMm) * TWIPS_PER_MM);
    this.textHeight = Math.round((page.heightMm - page.marginTopMm - page.marginBottomMm) * TWIPS_PER_MM);
  }

  /** The DOCX package bytes. */
  write(): Uint8Array {
    // Register heading bookmarks first so that links and the TOC resolve forward references.
    this.registerHeadings(this.doc.blocks);
    for (const [, type, target] of [
      [0, REL.styles, "styles.xml"],
      [0, REL.numbering, "numbering.xml"],
      [0, REL.settings, "settings.xml"],
      [0, REL.footnotes, "footnotes.xml"],
      [0, REL.footer, "footer1.xml"],
    ] as const) {
      this.addRel(type, target);
    }
    const footerRel = this.documentPart.rels[4].id;
    const ctx: Ctx = { indent: 0, width: this.textWidth, style: null, footnote: false, quote: 0, listDepth: 0 };
    const body = this.titleBlock() + this.blocks(this.doc.blocks, ctx);
    const documentXml =
      `${XML_DECL}<w:document xmlns:w="${NS.w}" xmlns:r="${NS.r}" xmlns:m="${NS.m}" xmlns:wp="${NS.wp}" xmlns:a="${NS.a}" xmlns:pic="${NS.pic}">` +
      `<w:body>${body || "<w:p/>"}${this.sectPr(footerRel)}</w:body></w:document>`;

    const files: Zippable = {
      "[Content_Types].xml": utf8(contentTypesXml(this.extensions)),
      "_rels/.rels": utf8(
        relsXml([
          { id: "rId1", type: REL.officeDocument, target: "word/document.xml" },
          { id: "rId2", type: REL.core, target: "docProps/core.xml" },
          { id: "rId3", type: REL.app, target: "docProps/app.xml" },
        ]),
      ),
      "docProps/core.xml": utf8(coreXml(this.doc.meta)),
      "docProps/app.xml": utf8(appXml()),
      "word/document.xml": utf8(documentXml),
      "word/_rels/document.xml.rels": utf8(relsXml(this.documentPart.rels)),
      "word/styles.xml": utf8(stylesXml(this.doc.meta.lang, this.textWidth)),
      "word/numbering.xml": utf8(numberingXml(this.nums)),
      "word/settings.xml": utf8(settingsXml(this.doc.meta.lang)),
      "word/footnotes.xml": utf8(footnotesXml(this.footnotes)),
      "word/_rels/footnotes.xml.rels": utf8(relsXml(this.footnotesPart.rels)),
      "word/footer1.xml": utf8(footerXml()),
    };
    for (const item of this.media) files[`word/media/${item.name}`] = [item.bytes, { level: 0 }];
    return zipSync(files, { level: 6 });
  }

  // --- Package helpers ----------------------------------------------------------

  private addRel(type: string, target: string, external = false): string {
    const id = `rId${this.part.nextRel++}`;
    this.part.rels.push({ id, type, target, external });
    return id;
  }

  private imageRel(image: ResolvedImage): string {
    let entry = this.media.find((m) => m.image === image || m.bytes === image.bytes);
    if (!entry) {
      const ext = image.mime === "image/png" ? "png" : image.mime === "image/gif" ? "gif" : "jpeg";
      this.extensions.add(ext);
      entry = { name: `image${this.media.length + 1}.${ext}`, bytes: image.bytes, image };
      this.media.push(entry);
    }
    const target = `media/${entry.name}`;
    const existing = this.part.rels.find((r) => r.type === REL.image && r.target === target);
    return existing ? existing.id : this.addRel(REL.image, target);
  }

  private registerHeadings(blocks: Block[]): void {
    for (const block of blocks) {
      if (block.type === "heading" && block.id) this.bookmarks.name(block.id);
      else if (block.type === "quote" || block.type === "callout") this.registerHeadings(block.blocks);
      else if (block.type === "list") for (const item of block.items) this.registerHeadings(item.blocks);
      else if (block.type === "deflist") for (const item of block.items) for (const def of item.definitions) this.registerHeadings(def);
    }
  }

  /** Bookmark start/end around a heading's content. */
  private headingBookmark(block: Extract<Block, { type: "heading" }>): [string, string] {
    const name = block.id ? this.bookmarks.name(block.id) : null;
    if (!name) return ["", ""];
    const id = this.bookmarkId++;
    return [`<w:bookmarkStart w:id="${id}" w:name="${attr(name)}"/>`, `<w:bookmarkEnd w:id="${id}"/>`];
  }

  private sectPr(footerRel: string): string {
    const page = this.doc.page;
    const tw = (mm: number) => Math.round(mm * TWIPS_PER_MM);
    return (
      `<w:sectPr><w:footerReference w:type="default" r:id="${footerRel}"/>` +
      `<w:pgSz w:w="${tw(page.widthMm)}" w:h="${tw(page.heightMm)}"${page.landscape ? ' w:orient="landscape"' : ""}/>` +
      `<w:pgMar w:top="${tw(page.marginTopMm)}" w:right="${tw(page.marginRightMm)}" w:bottom="${tw(page.marginBottomMm)}" ` +
      `w:left="${tw(page.marginLeftMm)}" w:header="567" w:footer="567" w:gutter="0"/>` +
      '<w:cols w:space="720"/><w:docGrid w:linePitch="360"/></w:sectPr>'
    );
  }

  private titleBlock(): string {
    const meta = this.doc.meta;
    if (!meta.titleBlock) return "";
    let xml = `<w:p>${pPrXml({ style: "Title" })}${textRun(meta.title, {})}</w:p>`;
    if (meta.subtitle) xml += `<w:p>${pPrXml({ style: "Subtitle" })}${textRun(meta.subtitle, {})}</w:p>`;
    const author = meta.author ? `<w:p>${pPrXml({ style: "Author" })}${textRun(meta.author, {})}</w:p>` : "";
    const date = meta.date ? `<w:p>${pPrXml({ style: "Date" })}${textRun(meta.date, {})}</w:p>` : "";
    if (!date && author) return xml + author.replace('<w:pStyle w:val="Author"/>', '<w:pStyle w:val="Date"/>');
    return xml + author + date;
  }

  // --- Blocks -------------------------------------------------------------------

  private blocks(blocks: Block[], ctx: Ctx): string {
    return blocks.map((block) => this.block(block, ctx)).join("");
  }

  /** Base paragraph properties for the context (quote indentation and border). */
  private base(ctx: Ctx, extra: PPr = {}): PPr {
    const p: PPr = { ...extra };
    if (ctx.quote > 0 && p.style === undefined) p.style = "Quote";
    if (p.style === undefined && ctx.style) p.style = ctx.style;
    if (ctx.indent > 0 && p.indLeft === undefined) p.indLeft = ctx.indent;
    return p;
  }

  private block(block: Block, ctx: Ctx): string {
    switch (block.type) {
      case "heading": {
        const [start, end] = this.headingBookmark(block);
        const level = Math.min(6, Math.max(1, block.level));
        return `<w:p>${pPrXml(this.base(ctx, { style: `Heading${level}` }))}${start}${this.inlines(block.inlines, ctx)}${end}</w:p>`;
      }
      case "paragraph": {
        const figure = block.align === "center" && block.inlines.every((i) => i.type === "image");
        const p = this.base(ctx, figure ? { style: "Figure" } : {});
        if (!figure && block.align) p.jc = block.align === "center" ? "center" : block.align === "right" ? "right" : "left";
        return `<w:p>${pPrXml(p)}${this.inlines(block.inlines, ctx)}</w:p>`;
      }
      case "list":
        return this.list(block, ctx);
      case "deflist":
        return block.items
          .map(
            (item) =>
              `<w:p>${pPrXml(this.base(ctx, { style: "DefinitionTerm" }))}${this.inlines(item.term, ctx)}</w:p>` +
              item.definitions
                .map((def) => this.blocks(def, { ...ctx, indent: ctx.indent + 567, width: ctx.width - 567, style: "Definition" }))
                .join(""),
          )
          .join("");
      case "quote":
        return this.blocks(block.blocks, { ...ctx, indent: ctx.indent + 284, width: ctx.width - 284, quote: ctx.quote + 1 });
      case "callout":
        return this.callout(block, ctx);
      case "code":
        return this.code(block.lines, ctx);
      case "table":
        return this.table(block, ctx);
      case "math":
        return this.displayMath(block.math, ctx);
      case "diagram": {
        if (block.resolved) {
          return `<w:p>${pPrXml(this.base(ctx, { style: "Figure" }))}${this.image(block.resolved, diagramAlt(block.source), ctx)}</w:p>`;
        }
        return this.code(
          block.source
            .replace(/\n$/, "")
            .split("\n")
            .map((line): Inline[] => (line ? [{ type: "text", text: line, marks: {} }] : [])),
          ctx,
        );
      }
      case "hr":
        return `<w:p>${pPrXml({ border: BORDER("bottom", 6, "C8CDD3", 1), spacingBefore: 120, spacingAfter: 240, indLeft: ctx.indent || undefined })}</w:p>`;
      case "toc":
        return this.toc(block.entries, ctx);
      default:
        return "";
    }
  }

  private list(block: Extract<Block, { type: "list" }>, ctx: Ctx): string {
    const level = Math.min(8, ctx.listDepth);
    const task = block.items.some((item) => item.checked !== null);
    let numId: number | undefined;
    if (!task) {
      numId = this.nums.length + 1;
      this.nums.push({
        numId,
        abstractId: block.ordered ? ABSTRACT_ORDERED : ABSTRACT_BULLET,
        level,
        start: block.ordered ? Math.max(0, block.start) : null,
      });
    }
    // Explicit indentation: the list level's own indent plus enclosing quotes/definitions.
    const left = ctx.indent + LIST_INDENT;
    const inner: Ctx = {
      ...ctx,
      indent: left,
      width: ctx.width - LIST_INDENT,
      listDepth: ctx.listDepth + 1,
      style: ctx.style === "FootnoteText" ? ctx.style : null,
    };
    return block.items.map((item) => this.listItem(item, numId, level, left, inner, ctx)).join("");
  }

  private listItem(item: ListItem, numId: number | undefined, level: number, left: number, inner: Ctx, outer: Ctx): string {
    const [first, ...rest] = item.blocks;
    let firstXml: string;
    const style = outer.quote > 0 ? "Quote" : (outer.style ?? "ListParagraph");
    const pPr: PPr = { style, numId, ilvl: numId !== undefined ? level : undefined, indLeft: left, indHanging: LIST_INDENT, spacingAfter: 60 };
    const glyph = item.checked === null ? "" : this.checkbox(item.checked) + "<w:r><w:tab/></w:r>";
    if (first && first.type === "paragraph") {
      firstXml = `<w:p>${pPrXml(pPr)}${glyph}${this.inlines(first.inlines, inner)}</w:p>`;
    } else if (first && first.type === "heading") {
      // A heading inside a list item stays a list item: bold text, with its bookmark for links and the TOC.
      const [start, end] = this.headingBookmark(first);
      firstXml = `<w:p>${pPrXml(pPr)}${glyph}${start}${this.inlines(first.inlines, inner, { bold: true })}${end}</w:p>`;
    } else {
      firstXml = `<w:p>${pPrXml(pPr)}${glyph}</w:p>` + (first ? this.block(first, inner) : "");
    }
    return firstXml + this.blocks(rest, inner);
  }

  private checkbox(checked: boolean): string {
    return `<w:r><w:rPr><w:rFonts w:ascii="Segoe UI Symbol" w:hAnsi="Segoe UI Symbol" w:cs="Segoe UI Symbol"/></w:rPr><w:t>${checkboxGlyph(checked)}</w:t></w:r>`;
  }

  private code(lines: Inline[][], ctx: Ctx): string {
    const runs = lines
      .map((line, i) => (i > 0 ? "<w:r><w:br/></w:r>" : "") + line.map((inline) => (inline.type === "text" ? textRun(inline.text, { ...inline.marks, code: false }) : "")).join(""))
      .join("");
    // Short blocks are kept on one page.
    const p: PPr = { style: "SourceCode", keepLines: lines.length <= 40 };
    if (ctx.indent > 0) p.indLeft = ctx.indent + 85;
    return `<w:p>${pPrXml(p)}${runs}</w:p>`;
  }

  private callout(block: Extract<Block, { type: "callout" }>, ctx: Ctx): string {
    const colors = CALLOUT_COLORS[block.kind];
    const width = ctx.width;
    const inner: Ctx = { indent: 0, width: width - 400, style: null, footnote: ctx.footnote, quote: 0, listDepth: 0 };
    const title = `<w:p>${pPrXml({ keepNext: true, spacingAfter: 60 })}${this.inlines(block.title, inner, { bold: true, color: colors.accent })}</w:p>`;
    const content = this.blocks(block.blocks, inner);
    const borders =
      `<w:top w:val="nil"/><w:left w:val="single" w:sz="24" w:space="0" w:color="${colors.accent}"/>` +
      `<w:bottom w:val="nil"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/>`;
    return (
      `<w:tbl><w:tblPr><w:tblW w:w="${width}" w:type="dxa"/>${ctx.indent > 0 ? `<w:tblInd w:w="${ctx.indent}" w:type="dxa"/>` : ""}` +
      `<w:tblBorders>${borders}</w:tblBorders><w:tblLayout w:type="fixed"/>` +
      '<w:tblCellMar><w:top w:w="100" w:type="dxa"/><w:left w:w="200" w:type="dxa"/><w:bottom w:w="40" w:type="dxa"/><w:right w:w="200" w:type="dxa"/></w:tblCellMar>' +
      '<w:tblLook w:val="0000" w:firstRow="0" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="1" w:noVBand="1"/></w:tblPr>' +
      `<w:tblGrid><w:gridCol w:w="${width}"/></w:tblGrid>` +
      `<w:tr><w:trPr><w:cantSplit/></w:trPr><w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${colors.fill}"/></w:tcPr>` +
      `${title}${content}${content.endsWith("</w:p>") ? "" : "<w:p/>"}</w:tc></w:tr></w:tbl>` +
      // A table directly followed by another one would merge: always separate with an empty paragraph.
      `<w:p>${pPrXml({ spacingAfter: 60 })}</w:p>`
    );
  }

  private table(block: Extract<Block, { type: "table" }>, ctx: Ctx): string {
    const width = ctx.width;
    const columns = block.columns.length;
    const widths = columnWidths(
      block.rows.map((row) => row.map((cell) => plainText(cell.inlines))),
      columns,
      width,
      600,
    );
    const inner: Ctx = { indent: 0, width: 0, style: "Compact", footnote: ctx.footnote, quote: 0, listDepth: 0 };
    const rows = block.rows
      .map((row, r) => {
        const header = r < block.headerRows;
        const cells = row
          .map((cell, c) => {
            const align = cell.align ?? block.columns[c];
            const jc = alignJc(align);
            const cellCtx = { ...inner, width: widths[c] - 216 };
            const shading = header ? '<w:shd w:val="clear" w:color="auto" w:fill="F3F4F6"/>' : "";
            return (
              `<w:tc><w:tcPr><w:tcW w:w="${widths[c]}" w:type="dxa"/>${shading}</w:tcPr>` +
              `<w:p>${pPrXml({ style: "Compact", keepNext: header, jc })}${this.inlines(cell.inlines, cellCtx, header ? { bold: true } : {})}</w:p></w:tc>`
            );
          })
          .join("");
        const trPr = header ? "<w:trPr><w:cantSplit/><w:tblHeader/></w:trPr>" : "<w:trPr><w:cantSplit/></w:trPr>";
        return `<w:tr>${trPr}${cells}</w:tr>`;
      })
      .join("");
    return (
      `<w:tbl><w:tblPr><w:tblStyle w:val="MarkdownTable"/><w:tblW w:w="${width}" w:type="dxa"/>` +
      (ctx.indent > 0 ? `<w:tblInd w:w="${ctx.indent}" w:type="dxa"/>` : "") +
      '<w:tblLayout w:type="fixed"/><w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="1" w:noVBand="1"/></w:tblPr>' +
      `<w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>${rows}</w:tbl>` +
      `<w:p>${pPrXml({ spacingAfter: 60 })}</w:p>`
    );
  }

  private displayMath(math: MathData, ctx: Ctx): string {
    const omml = this.omml(math);
    if (omml === null) {
      return `<w:p>${pPrXml(this.base(ctx, { jc: "center" }))}${textRun(math.tex, { code: true })}</w:p>`;
    }
    return (
      `<w:p>${pPrXml(this.base(ctx, { keepLines: true }))}<m:oMathPara><m:oMathParaPr><m:jc m:val="center"/></m:oMathParaPr>` +
      `<m:oMath>${omml}</m:oMath></m:oMathPara></w:p>`
    );
  }

  private omml(math: MathData): string | null {
    if (!math.mathml) return null;
    try {
      return mathmlToOmml(math.mathml);
    } catch {
      return null;
    }
  }

  private toc(entries: TocEntry[], ctx: Ctx): string {
    const begin =
      '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> TOC \\o "1-3" \\h \\z \\u </w:instrText></w:r>' +
      '<w:r><w:fldChar w:fldCharType="separate"/></w:r>';
    const end = '<w:r><w:fldChar w:fldCharType="end"/></w:r>';
    const minLevel = entries.length > 0 ? Math.min(...entries.map((e) => e.level)) : 1;
    const shown = entries.filter((e) => e.level - minLevel < 3);
    if (shown.length === 0) return `<w:p>${pPrXml(this.base(ctx))}${begin}${end}</w:p>`;
    return shown
      .map((entry, i) => {
        const level = Math.min(6, entry.level - minLevel + 1);
        const anchor = entry.id ? this.bookmarks.name(entry.id) : null;
        const run = textRun(entry.text, {});
        const link = anchor ? `<w:hyperlink w:anchor="${attr(anchor)}" w:history="1">${run}</w:hyperlink>` : run;
        return `<w:p>${pPrXml({ style: `TOC${level}` })}${i === 0 ? begin : ""}${link}${i === shown.length - 1 ? end : ""}</w:p>`;
      })
      .join("");
  }

  // --- Inlines --------------------------------------------------------------------

  private inlines(inlines: Inline[], ctx: Ctx, extra: Marks = {}, link: "external" | "internal" | null = null): string {
    let xml = "";
    for (const inline of inlines) {
      switch (inline.type) {
        case "text":
          xml += textRun(inline.text, { ...extra, ...inline.marks }, link ? { style: "Hyperlink" } : {});
          break;
        case "break":
          xml += "<w:r><w:br/></w:r>";
          break;
        case "tab":
          xml += "<w:r><w:tab/></w:r>";
          break;
        case "checkbox":
          xml += this.checkbox(inline.checked);
          break;
        case "link":
          xml += this.link(inline.href, inline.children, ctx, extra);
          break;
        case "image":
          if (inline.resolved) xml += this.image(inline.resolved, inline.alt || inline.title, ctx);
          else xml += textRun(imageFallback(inline), { ...extra, italic: true }, { color: "6A737D" });
          break;
        case "math": {
          const omml = this.omml(inline.math);
          xml += omml !== null ? `<m:oMath>${omml}</m:oMath>` : textRun(inline.math.tex, { ...extra, code: true });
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
    if (href.startsWith("#")) {
      const target = decodeFragment(href.slice(1));
      const anchor = target ? this.bookmarks.lookup(target) : null;
      if (!anchor) return this.inlines(children, ctx, extra);
      return `<w:hyperlink w:anchor="${attr(anchor)}" w:history="1">${this.inlines(children, ctx, extra, "internal")}</w:hyperlink>`;
    }
    const target = normalizeHref(href);
    if (!target) return this.inlines(children, ctx, extra);
    const id = this.addRel(REL.hyperlink, target, true);
    return `<w:hyperlink r:id="${id}" w:history="1">${this.inlines(children, ctx, extra, "external")}</w:hyperlink>`;
  }

  private footnote(blocks: Block[], ctx: Ctx): string {
    if (ctx.footnote) {
      // Word has no nested footnotes: inline the text in brackets.
      const text = blocks.map((b) => (b.type === "paragraph" ? plainText(b.inlines) : "")).join(" ").trim();
      return text ? textRun(` (${text})`, {}) : "";
    }
    const id = this.footnotes.length + 1;
    const previous = this.part;
    this.part = this.footnotesPart;
    const noteCtx: Ctx = { indent: 0, width: this.textWidth, style: "FootnoteText", footnote: true, quote: 0, listDepth: 0 };
    let content = this.blocks(blocks.length > 0 ? blocks : [{ type: "paragraph", inlines: [] }], noteCtx);
    this.part = previous;
    const ref = '<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteRef/></w:r><w:r><w:t xml:space="preserve"> </w:t></w:r>';
    const firstParagraph = /^<w:p>(<w:pPr>.*?<\/w:pPr>)?/.exec(content);
    if (firstParagraph) {
      content = firstParagraph[0] + ref + content.slice(firstParagraph[0].length);
    } else {
      content = `<w:p>${pPrXml({ style: "FootnoteText" })}${ref}</w:p>${content}`;
    }
    if (!content.endsWith("</w:p>")) content += `<w:p>${pPrXml({ style: "FootnoteText" })}</w:p>`;
    this.footnotes.push(`<w:footnote w:id="${id}">${content}</w:footnote>`);
    return `<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteReference w:id="${id}"/></w:r>`;
  }

  private image(image: ResolvedImage, alt: string, ctx: Ctx): string {
    const rel = this.imageRel(image);
    const maxWidth = Math.max(720, ctx.width > 0 ? ctx.width : this.textWidth) * EMU_PER_TWIP;
    const maxHeight = this.textHeight * 0.85 * EMU_PER_TWIP;
    let cx = image.width * EMU_PER_PX;
    let cy = image.height * EMU_PER_PX;
    const scale = Math.min(1, maxWidth / cx, maxHeight / cy);
    cx = Math.max(1, Math.round(cx * scale));
    cy = Math.max(1, Math.round(cy * scale));
    const id = ++this.docPrId;
    const descr = attr(alt);
    return (
      '<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">' +
      `<wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/>` +
      `<wp:docPr id="${id}" name="Picture ${id}" descr="${descr}"/>` +
      '<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>' +
      '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic>' +
      `<pic:nvPicPr><pic:cNvPr id="${id}" name="Picture ${id}" descr="${descr}"/><pic:cNvPicPr><a:picLocks noChangeAspect="1" noChangeArrowheads="1"/></pic:cNvPicPr></pic:nvPicPr>` +
      `<pic:blipFill><a:blip r:embed="${rel}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
      `<pic:spPr bwMode="auto"><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
      "</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>"
    );
  }
}

function alignJc(align: Alignment): PPr["jc"] {
  return align === "center" ? "center" : align === "right" ? "right" : undefined;
}

function decodeFragment(fragment: string): string {
  try {
    return decodeURIComponent(fragment);
  } catch {
    return fragment;
  }
}

/** Serialise a resolved document model to DOCX bytes. */
export function writeDocx(doc: OfficeDocument): Uint8Array {
  return new DocxWriter(doc).write();
}
