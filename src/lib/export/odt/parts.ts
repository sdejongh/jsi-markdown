/** Static and parameterised ODF parts: styles.xml, meta.xml, manifest, formula objects. */
import type { DocumentMeta, PageSetup } from "../model/types";
import { attr, esc, XML_DECL } from "../model/xml";

export const ODF_NS =
  'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" ' +
  'xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" ' +
  'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" ' +
  'xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" ' +
  'xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" ' +
  'xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" ' +
  'xmlns:xlink="http://www.w3.org/1999/xlink" ' +
  'xmlns:dc="http://purl.org/dc/elements/1.1/" ' +
  'xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0" ' +
  'xmlns:number="urn:oasis:names:tc:opendocument:xmlns:datastyle:1.0" ' +
  'xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" ' +
  'xmlns:math="http://www.w3.org/1998/Math/MathML" ' +
  'xmlns:loext="urn:org:documentfoundation:names:experimental:office:xmlns:loext:1.0"';

export const FONT_BODY = "Liberation Sans";
export const FONT_HEADING = "Liberation Sans";
export const FONT_MONO = "Liberation Mono";

export const FONT_DECLS =
  "<office:font-face-decls>" +
  `<style:font-face style:name="${FONT_BODY}" svg:font-family="'${FONT_BODY}'" style:font-family-generic="swiss" style:font-pitch="variable"/>` +
  `<style:font-face style:name="${FONT_MONO}" svg:font-family="'${FONT_MONO}'" style:font-family-generic="modern" style:font-pitch="fixed"/>` +
  "</office:font-face-decls>";

function cm(mm: number): string {
  return `${(mm / 10).toFixed(3)}cm`;
}

/** BCP 47 -> fo:language / fo:country attributes. */
export function languageAttrs(lang: string): string {
  const [language, region] = lang.split(/[-_]/);
  const l = /^[a-zA-Z]{2,8}$/.test(language ?? "") ? language.toLowerCase() : "en";
  const c = region && /^[a-zA-Z]{2}$/.test(region) ? region.toUpperCase() : null;
  return ` fo:language="${l}"${c ? ` fo:country="${c}"` : ""}`;
}

const HEADINGS = [
  { size: "17pt", color: "#1f3864", before: "0.55cm", after: "0.2cm" },
  { size: "14.5pt", color: "#1f3864", before: "0.5cm", after: "0.18cm" },
  { size: "13pt", color: "#243f60", before: "0.45cm", after: "0.15cm" },
  { size: "12pt", color: "#243f60", before: "0.4cm", after: "0.12cm" },
  { size: "11pt", color: "#404040", before: "0.35cm", after: "0.1cm" },
  { size: "11pt", color: "#595959", before: "0.35cm", after: "0.1cm", italic: true },
];

function pstyle(name: string, display: string, parent: string | null, props: string, extra = ""): string {
  return (
    `<style:style style:name="${name}" style:display-name="${display}" style:family="paragraph"` +
    `${parent ? ` style:parent-style-name="${parent}"` : ""}${extra}>${props}</style:style>`
  );
}

export function stylesXml(meta: DocumentMeta, page: PageSetup): string {
  const lang = languageAttrs(meta.lang);
  const headings = HEADINGS.map((h, i) =>
    pstyle(
      `Heading_20_${i + 1}`,
      `Heading ${i + 1}`,
      "Heading",
      `<style:paragraph-properties fo:margin-top="${h.before}" fo:margin-bottom="${h.after}" fo:keep-with-next="always"/>` +
        `<style:text-properties fo:font-size="${h.size}" fo:font-weight="bold" style:font-weight-complex="bold" fo:color="${h.color}"${h.italic ? ' fo:font-style="italic"' : ""}/>`,
      ` style:next-style-name="Text_20_body" style:default-outline-level="${i + 1}" style:class="text"`,
    ),
  ).join("");
  const contents = [1, 2, 3, 4, 5, 6]
    .map((level) =>
      pstyle(
        `Contents_20_${level}`,
        `Contents ${level}`,
        "Index",
        `<style:paragraph-properties fo:margin-left="${((level - 1) * 0.5).toFixed(2)}cm" fo:margin-bottom="0.1cm">` +
          `<style:tab-stops><style:tab-stop style:position="${cm(page.widthMm - page.marginLeftMm - page.marginRightMm - (level - 1) * 5)}" style:type="right" style:leader-style="dotted" style:leader-text="."/></style:tab-stops></style:paragraph-properties>`,
        ' style:class="index"',
      ),
    )
    .join("");
  const outline = Array.from(
    { length: 10 },
    (_, i) =>
      `<text:outline-level-style text:level="${i + 1}" style:num-format=""><style:list-level-properties text:list-level-position-and-space-mode="label-alignment">` +
      '<style:list-level-label-alignment text:label-followed-by="nothing"/></style:list-level-properties></text:outline-level-style>',
  ).join("");
  return (
    `${XML_DECL}<office:document-styles ${ODF_NS} office:version="1.3">${FONT_DECLS}<office:styles>` +
    '<style:default-style style:family="graphic"><style:graphic-properties svg:stroke-color="#3465a4" draw:fill-color="#729fcf"/></style:default-style>' +
    '<style:default-style style:family="paragraph"><style:paragraph-properties fo:hyphenation-ladder-count="no-limit" style:writing-mode="page" style:tab-stop-distance="1.25cm"/>' +
    `<style:text-properties style:font-name="${FONT_BODY}" fo:font-size="11pt"${lang} fo:hyphenate="false"/></style:default-style>` +
    '<style:default-style style:family="table"><style:table-properties table:border-model="collapsing"/></style:default-style>' +
    '<style:default-style style:family="table-row"><style:table-row-properties fo:keep-together="auto"/></style:default-style>' +
    pstyle("Standard", "Standard", null, "", ' style:class="text"') +
    pstyle(
      "Text_20_body",
      "Text body",
      "Standard",
      '<style:paragraph-properties fo:margin-top="0cm" fo:margin-bottom="0.25cm" fo:line-height="115%"/>',
      ' style:class="text"',
    ) +
    pstyle(
      "Heading",
      "Heading",
      "Standard",
      '<style:paragraph-properties fo:margin-top="0.42cm" fo:margin-bottom="0.21cm" fo:keep-with-next="always"/>' +
        `<style:text-properties style:font-name="${FONT_HEADING}" fo:font-size="14pt"/>`,
      ' style:next-style-name="Text_20_body" style:class="text"',
    ) +
    headings +
    pstyle(
      "Title",
      "Title",
      "Heading",
      '<style:paragraph-properties fo:margin-top="0cm" fo:margin-bottom="0.2cm"/><style:text-properties fo:font-size="26pt" fo:color="#1f3864"/>',
      ' style:next-style-name="Subtitle" style:class="chapter"',
    ) +
    pstyle(
      "Subtitle",
      "Subtitle",
      "Heading",
      '<style:paragraph-properties fo:margin-top="0cm" fo:margin-bottom="0.2cm"/><style:text-properties fo:font-size="14pt" fo:color="#595959"/>',
      ' style:class="chapter"',
    ) +
    pstyle("Author", "Author", "Text_20_body", '<style:paragraph-properties fo:margin-bottom="0.05cm"/><style:text-properties fo:color="#404040"/>') +
    pstyle(
      "Date",
      "Date",
      "Text_20_body",
      '<style:paragraph-properties fo:margin-bottom="0.6cm" fo:padding-bottom="0.25cm" fo:border-bottom="0.5pt solid #c8cdd3"/><style:text-properties fo:color="#595959"/>',
    ) +
    pstyle(
      "Quotations",
      "Quotations",
      "Text_20_body",
      '<style:paragraph-properties fo:margin-left="0.5cm" fo:margin-right="0.5cm" fo:margin-bottom="0.18cm" fo:padding-left="0.3cm" fo:border-left="1.5pt solid #c8cdd3" fo:border-right="none" fo:border-top="none" fo:border-bottom="none" style:join-border="true"/>' +
        '<style:text-properties fo:font-style="italic" fo:color="#404040"/>',
      ' style:class="html"',
    ) +
    pstyle(
      "Preformatted_20_Text",
      "Preformatted Text",
      "Standard",
      '<style:paragraph-properties fo:margin-top="0.1cm" fo:margin-bottom="0.35cm" fo:padding="0.18cm" fo:border="0.5pt solid #e1e4e8" fo:background-color="#f6f8fa" fo:line-height="100%"/>' +
        `<style:text-properties style:font-name="${FONT_MONO}" fo:font-size="9pt" fo:color="#24292e"/>`,
      ' style:class="html"',
    ) +
    pstyle("Table_20_Contents", "Table Contents", "Standard", '<style:paragraph-properties fo:margin-top="0.03cm" fo:margin-bottom="0.03cm"/>', ' style:class="extra"') +
    pstyle("Table_20_Heading", "Table Heading", "Table_20_Contents", '<style:text-properties fo:font-weight="bold"/>', ' style:class="extra"') +
    pstyle("Footnote", "Footnote", "Standard", '<style:paragraph-properties fo:margin-left="0.4cm" fo:text-indent="-0.4cm" fo:margin-bottom="0.05cm"/><style:text-properties fo:font-size="9pt"/>', ' style:class="extra"') +
    pstyle("Footer", "Footer", "Standard", '<style:paragraph-properties fo:text-align="center"/><style:text-properties fo:font-size="9pt" fo:color="#7f7f7f"/>', ' style:class="extra"') +
    pstyle("List_20_Paragraph", "List Paragraph", "Text_20_body", '<style:paragraph-properties fo:margin-bottom="0.1cm"/>', ' style:class="list"') +
    pstyle("Quotation_20_List", "Quotation List", "List_20_Paragraph", '<style:text-properties fo:font-style="italic" fo:color="#404040"/>', ' style:class="list"') +
    pstyle("Definition_20_Term", "Definition Term", "Text_20_body", '<style:paragraph-properties fo:margin-bottom="0.05cm" fo:keep-with-next="always"/><style:text-properties fo:font-weight="bold"/>', ' style:class="html"') +
    pstyle("Definition", "Definition", "Text_20_body", '<style:paragraph-properties fo:margin-left="1cm"/>', ' style:class="html"') +
    pstyle("Figure", "Figure", "Text_20_body", '<style:paragraph-properties fo:text-align="center" fo:margin-top="0.2cm" fo:margin-bottom="0.3cm"/>', ' style:class="extra"') +
    pstyle("Formula_20_Block", "Formula Block", "Text_20_body", '<style:paragraph-properties fo:text-align="center" fo:margin-top="0.1cm" fo:margin-bottom="0.3cm" fo:keep-together="always"/>') +
    pstyle("Horizontal_20_Line", "Horizontal Line", "Standard", '<style:paragraph-properties fo:margin-top="0.2cm" fo:margin-bottom="0.4cm" fo:padding="0cm" fo:border-bottom="0.75pt solid #c8cdd3"/><style:text-properties fo:font-size="4pt"/>', ' style:class="html"') +
    pstyle("Callout_20_Title", "Callout Title", "Text_20_body", '<style:paragraph-properties fo:margin-bottom="0.1cm" fo:keep-with-next="always"/><style:text-properties fo:font-weight="bold"/>') +
    pstyle("Index", "Index", "Standard", "", ' style:class="index"') +
    pstyle("Contents_20_Heading", "Contents Heading", "Heading", '<style:text-properties fo:font-size="16pt" fo:font-weight="bold"/>', ' style:class="index"') +
    contents +
    // Text styles
    `<style:style style:name="Source_20_Text" style:display-name="Source Text" style:family="text"><style:text-properties style:font-name="${FONT_MONO}" fo:font-size="90%" fo:background-color="#eff1f3"/></style:style>` +
    `<style:style style:name="Keyboard" style:display-name="Keyboard" style:family="text"><style:text-properties style:font-name="${FONT_MONO}" fo:font-size="90%" fo:background-color="#f0f0f0" fo:font-weight="bold"/></style:style>` +
    '<style:style style:name="Internet_20_link" style:display-name="Internet link" style:family="text"><style:text-properties fo:color="#0563c1" style:text-underline-style="solid" style:text-underline-width="auto" style:text-underline-color="font-color"/></style:style>' +
    '<style:style style:name="Visited_20_Internet_20_Link" style:display-name="Visited Internet Link" style:family="text"><style:text-properties fo:color="#800080" style:text-underline-style="solid" style:text-underline-width="auto" style:text-underline-color="font-color"/></style:style>' +
    '<style:style style:name="Footnote_20_Symbol" style:display-name="Footnote Symbol" style:family="text"/>' +
    '<style:style style:name="Footnote_20_anchor" style:display-name="Footnote anchor" style:family="text"><style:text-properties style:text-position="super 58%"/></style:style>' +
    '<style:style style:name="Index_20_Link" style:display-name="Index Link" style:family="text"/>' +
    // Graphics
    '<style:style style:name="Graphics" style:family="graphic"><style:graphic-properties text:anchor-type="as-char" svg:y="0cm" style:wrap="none" style:vertical-pos="top" style:vertical-rel="baseline" fo:border="none"/></style:style>' +
    '<style:style style:name="Formula" style:family="graphic"><style:graphic-properties text:anchor-type="as-char" svg:y="0cm" style:vertical-pos="middle" style:vertical-rel="text" fo:border="none"/></style:style>' +
    `<text:outline-style style:name="Outline">${outline}</text:outline-style>` +
    '<text:notes-configuration text:note-class="footnote" text:citation-style-name="Footnote_20_Symbol" text:citation-body-style-name="Footnote_20_anchor" style:num-format="1" text:start-value="0" text:footnotes-position="page" text:start-numbering-at="document"/>' +
    '<text:notes-configuration text:note-class="endnote" style:num-format="i" text:start-value="0"/>' +
    "</office:styles><office:automatic-styles>" +
    `<style:page-layout style:name="pm1"><style:page-layout-properties fo:page-width="${cm(page.widthMm)}" fo:page-height="${cm(page.heightMm)}" ` +
    `style:print-orientation="${page.landscape ? "landscape" : "portrait"}" fo:margin-top="${cm(page.marginTopMm)}" fo:margin-bottom="${cm(Math.max(0, page.marginBottomMm - 10))}" ` +
    `fo:margin-left="${cm(page.marginLeftMm)}" fo:margin-right="${cm(page.marginRightMm)}" style:writing-mode="lr-tb"/>` +
    '<style:footer-style><style:header-footer-properties fo:min-height="0.6cm" fo:margin-top="0.4cm"/></style:footer-style></style:page-layout>' +
    "</office:automatic-styles><office:master-styles>" +
    '<style:master-page style:name="Standard" style:page-layout-name="pm1"><style:footer><text:p text:style-name="Footer"><text:page-number text:select-page="current">1</text:page-number></text:p></style:footer></style:master-page>' +
    `</office:master-styles></office:document-styles>`
  );
}

function isoLocal(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, "");
}

export function metaXml(meta: DocumentMeta): string {
  const created = isoLocal(meta.created);
  return (
    `${XML_DECL}<office:document-meta ${ODF_NS} office:version="1.3"><office:meta>` +
    "<meta:generator>JSI Markdown</meta:generator>" +
    `<dc:title>${esc(meta.title)}</dc:title>` +
    (meta.subtitle ? `<dc:subject>${esc(meta.subtitle)}</dc:subject>` : "") +
    (meta.author ? `<meta:initial-creator>${esc(meta.author)}</meta:initial-creator><dc:creator>${esc(meta.author)}</dc:creator>` : "") +
    `<meta:creation-date>${created}</meta:creation-date><dc:date>${created}</dc:date>` +
    `<dc:language>${esc(meta.lang)}</dc:language>` +
    "</office:meta></office:document-meta>"
  );
}

export function manifestXml(entries: { path: string; type: string }[]): string {
  const items = entries.map((e) => `<manifest:file-entry manifest:full-path="${attr(e.path)}" manifest:media-type="${attr(e.type)}"/>`).join("");
  return (
    `${XML_DECL}<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3">` +
    '<manifest:file-entry manifest:full-path="/" manifest:version="1.3" manifest:media-type="application/vnd.oasis.opendocument.text"/>' +
    items +
    "</manifest:manifest>"
  );
}

export function formulaSettingsXml(textMode: boolean): string {
  return (
    `${XML_DECL}<office:document-settings xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" ` +
    'xmlns:config="urn:oasis:names:tc:opendocument:xmlns:config:1.0" office:version="1.3"><office:settings>' +
    '<config:config-item-set config:name="ooo:configuration-settings">' +
    `<config:config-item config:name="IsTextMode" config:type="boolean">${textMode}</config:config-item>` +
    "</config:config-item-set></office:settings></office:document-settings>"
  );
}
