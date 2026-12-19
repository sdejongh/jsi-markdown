/** Static and parameterised OOXML parts: styles, numbering, settings, package files. */
import { attr, esc, XML_DECL } from "../model/xml";
import type { DocumentMeta } from "../model/types";

export const NS = {
  w: "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
  r: "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
  m: "http://schemas.openxmlformats.org/officeDocument/2006/math",
  wp: "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing",
  a: "http://schemas.openxmlformats.org/drawingml/2006/main",
  pic: "http://schemas.openxmlformats.org/drawingml/2006/picture",
  rels: "http://schemas.openxmlformats.org/package/2006/relationships",
};

export const REL = {
  officeDocument: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument",
  core: "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties",
  app: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties",
  styles: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles",
  numbering: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering",
  settings: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings",
  footnotes: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes",
  footer: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer",
  hyperlink: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink",
  image: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image",
};

export interface Relationship {
  id: string;
  type: string;
  target: string;
  external?: boolean;
}

export function relsXml(rels: Relationship[]): string {
  const items = rels
    .map((r) => `<Relationship Id="${attr(r.id)}" Type="${attr(r.type)}" Target="${attr(r.target)}"${r.external ? ' TargetMode="External"' : ""}/>`)
    .join("");
  return `${XML_DECL}<Relationships xmlns="${NS.rels}">${items}</Relationships>`;
}

export function contentTypesXml(extensions: Set<string>): string {
  const mimes: Record<string, string> = { png: "image/png", jpeg: "image/jpeg", gif: "image/gif" };
  const defaults = [...extensions].map((ext) => `<Default Extension="${ext}" ContentType="${mimes[ext]}"/>`).join("");
  const override = (part: string, type: string) => `<Override PartName="${part}" ContentType="${type}"/>`;
  const wml = "application/vnd.openxmlformats-officedocument.wordprocessingml";
  return (
    `${XML_DECL}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    defaults +
    override("/word/document.xml", `${wml}.document.main+xml`) +
    override("/word/styles.xml", `${wml}.styles+xml`) +
    override("/word/numbering.xml", `${wml}.numbering+xml`) +
    override("/word/settings.xml", `${wml}.settings+xml`) +
    override("/word/footnotes.xml", `${wml}.footnotes+xml`) +
    override("/word/footer1.xml", `${wml}.footer+xml`) +
    override("/docProps/core.xml", "application/vnd.openxmlformats-package.core-properties+xml") +
    override("/docProps/app.xml", "application/vnd.openxmlformats-officedocument.extended-properties+xml") +
    "</Types>"
  );
}

function w3cdtf(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function coreXml(meta: DocumentMeta): string {
  const created = w3cdtf(meta.created);
  return (
    `${XML_DECL}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ` +
    'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" ' +
    'xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
    `<dc:title>${esc(meta.title)}</dc:title>` +
    (meta.subtitle ? `<dc:subject>${esc(meta.subtitle)}</dc:subject>` : "") +
    (meta.author ? `<dc:creator>${esc(meta.author)}</dc:creator>` : "") +
    `<dc:language>${esc(meta.lang)}</dc:language>` +
    `<dcterms:created xsi:type="dcterms:W3CDTF">${created}</dcterms:created>` +
    `<dcterms:modified xsi:type="dcterms:W3CDTF">${created}</dcterms:modified>` +
    "</cp:coreProperties>"
  );
}

export function appXml(): string {
  return (
    `${XML_DECL}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" ` +
    'xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">' +
    "<Application>JSI Markdown</Application><DocSecurity>0</DocSecurity></Properties>"
  );
}

export function settingsXml(lang: string): string {
  return (
    `${XML_DECL}<w:settings xmlns:w="${NS.w}" xmlns:m="${NS.m}">` +
    '<w:zoom w:percent="100"/><w:defaultTabStop w:val="709"/><w:characterSpacingControl w:val="doNotCompress"/>' +
    '<w:footnotePr><w:footnote w:id="-1"/><w:footnote w:id="0"/></w:footnotePr>' +
    '<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat>' +
    '<m:mathPr><m:mathFont m:val="Cambria Math"/><m:brkBin m:val="before"/><m:brkBinSub m:val="--"/><m:smallFrac m:val="0"/>' +
    '<m:dispDef/><m:lMargin m:val="0"/><m:rMargin m:val="0"/><m:defJc m:val="centerGroup"/><m:wrapIndent m:val="1440"/>' +
    '<m:intLim m:val="subSup"/><m:naryLim m:val="undOvr"/></m:mathPr>' +
    `<w:themeFontLang w:val="${attr(lang)}"/>` +
    "</w:settings>"
  );
}

export function footnotesXml(notes: string[]): string {
  return (
    `${XML_DECL}<w:footnotes xmlns:w="${NS.w}" xmlns:r="${NS.r}" xmlns:m="${NS.m}" xmlns:wp="${NS.wp}" xmlns:a="${NS.a}" xmlns:pic="${NS.pic}">` +
    '<w:footnote w:type="separator" w:id="-1"><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:separator/></w:r></w:p></w:footnote>' +
    '<w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>' +
    notes.join("") +
    "</w:footnotes>"
  );
}

export function footerXml(): string {
  return (
    `${XML_DECL}<w:ftr xmlns:w="${NS.w}" xmlns:r="${NS.r}"><w:p><w:pPr><w:pStyle w:val="Footer"/><w:jc w:val="center"/></w:pPr>` +
    '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>' +
    '<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>'
  );
}

// --- Numbering ------------------------------------------------------------------

/** Indentation step of list levels (twips). */
export const LIST_INDENT = 425;
export const ABSTRACT_BULLET = 0;
export const ABSTRACT_ORDERED = 1;
const LEVELS = 9;

const BULLETS: [string, string][] = [
  ["\uF0B7", "Symbol"],
  ["o", "Courier New"],
  ["\uF0A7", "Wingdings"],
];
const ORDERED_FORMATS = ["decimal", "lowerLetter", "lowerRoman"];

function levelPPr(level: number): string {
  return `<w:pPr><w:ind w:left="${LIST_INDENT * (level + 1)}" w:hanging="${LIST_INDENT}"/></w:pPr>`;
}

export function numberingXml(nums: { numId: number; abstractId: number; level: number; start: number | null }[]): string {
  let bullet = `<w:abstractNum w:abstractNumId="${ABSTRACT_BULLET}"><w:multiLevelType w:val="hybridMultilevel"/>`;
  let ordered = `<w:abstractNum w:abstractNumId="${ABSTRACT_ORDERED}"><w:multiLevelType w:val="hybridMultilevel"/>`;
  for (let level = 0; level < LEVELS; level++) {
    const [glyph, font] = BULLETS[level % BULLETS.length];
    bullet +=
      `<w:lvl w:ilvl="${level}"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="${glyph}"/><w:lvlJc w:val="left"/>` +
      `${levelPPr(level)}<w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:hint="default"/></w:rPr></w:lvl>`;
    ordered +=
      `<w:lvl w:ilvl="${level}"><w:start w:val="1"/><w:numFmt w:val="${ORDERED_FORMATS[level % ORDERED_FORMATS.length]}"/>` +
      `<w:lvlText w:val="%${level + 1}."/><w:lvlJc w:val="left"/>${levelPPr(level)}</w:lvl>`;
  }
  bullet += "</w:abstractNum>";
  ordered += "</w:abstractNum>";
  const instances = nums
    .map(
      (n) =>
        `<w:num w:numId="${n.numId}"><w:abstractNumId w:val="${n.abstractId}"/>` +
        (n.start !== null ? `<w:lvlOverride w:ilvl="${n.level}"><w:startOverride w:val="${n.start}"/></w:lvlOverride>` : "") +
        "</w:num>",
    )
    .join("");
  return `${XML_DECL}<w:numbering xmlns:w="${NS.w}">${bullet}${ordered}${instances}</w:numbering>`;
}

// --- Styles -----------------------------------------------------------------------

export const FONT_BODY = "Calibri";
export const FONT_HEADING = "Calibri Light";
export const FONT_MONO = "Consolas";
const MONO_FONTS = `<w:rFonts w:ascii="${FONT_MONO}" w:hAnsi="${FONT_MONO}" w:eastAsia="${FONT_MONO}" w:cs="${FONT_MONO}"/>`;

const HEADINGS: { size: number; color: string; before: number; after: number; italic?: boolean }[] = [
  { size: 32, color: "1F3864", before: 360, after: 120 },
  { size: 28, color: "1F3864", before: 320, after: 100 },
  { size: 26, color: "243F60", before: 280, after: 80 },
  { size: 24, color: "243F60", before: 240, after: 60 },
  { size: 22, color: "404040", before: 200, after: 40 },
  { size: 22, color: "595959", before: 200, after: 40, italic: true },
];

function paragraphStyle(id: string, name: string, pPr: string, rPr: string, extra = ""): string {
  return (
    `<w:style w:type="paragraph" w:customStyle="${/^[A-Z][a-z]/.test(name) && !BUILTIN.has(name) ? 1 : 0}" w:styleId="${id}">` +
    `<w:name w:val="${name}"/>${extra}${pPr ? `<w:pPr>${pPr}</w:pPr>` : ""}${rPr ? `<w:rPr>${rPr}</w:rPr>` : ""}</w:style>`
  );
}

const BUILTIN = new Set(["Normal", "Title", "Subtitle", "Quote", "List Paragraph", "Caption", "Intense Quote"]);

export function stylesXml(lang: string, textWidth: number): string {
  const headings = HEADINGS.map((h, i) => {
    const level = i + 1;
    return paragraphStyle(
      `Heading${level}`,
      `heading ${level}`,
      `<w:keepNext/><w:keepLines/><w:spacing w:before="${h.before}" w:after="${h.after}"/><w:outlineLvl w:val="${i}"/>`,
      `<w:rFonts w:ascii="${FONT_HEADING}" w:hAnsi="${FONT_HEADING}" w:eastAsia="${FONT_HEADING}" w:cs="${FONT_HEADING}"/>` +
        `<w:b/><w:bCs/>${h.italic ? "<w:i/><w:iCs/>" : ""}<w:color w:val="${h.color}"/><w:sz w:val="${h.size}"/><w:szCs w:val="${h.size}"/>`,
      '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/>',
    );
  }).join("");
  const tocs = [1, 2, 3, 4, 5, 6]
    .map((level) =>
      paragraphStyle(
        `TOC${level}`,
        `toc ${level}`,
        `<w:tabs><w:tab w:val="right" w:leader="dot" w:pos="${textWidth}"/></w:tabs><w:spacing w:after="60"/><w:ind w:left="${(level - 1) * 284}"/>`,
        "",
        '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="39"/>',
      ),
    )
    .join("");
  return (
    `${XML_DECL}<w:styles xmlns:w="${NS.w}">` +
    "<w:docDefaults><w:rPrDefault><w:rPr>" +
    `<w:rFonts w:ascii="${FONT_BODY}" w:hAnsi="${FONT_BODY}" w:eastAsia="${FONT_BODY}" w:cs="${FONT_BODY}"/>` +
    `<w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="${attr(lang)}" w:eastAsia="${attr(lang)}" w:bidi="ar-SA"/>` +
    '</w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
    // Paragraph styles
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
    headings +
    paragraphStyle(
      "Title",
      "Title",
      '<w:spacing w:before="0" w:after="120"/><w:contextualSpacing/>',
      `<w:rFonts w:ascii="${FONT_HEADING}" w:hAnsi="${FONT_HEADING}" w:eastAsia="${FONT_HEADING}" w:cs="${FONT_HEADING}"/><w:color w:val="1F3864"/><w:kern w:val="28"/><w:sz w:val="52"/><w:szCs w:val="52"/>`,
      '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="10"/><w:qFormat/>',
    ) +
    paragraphStyle(
      "Subtitle",
      "Subtitle",
      '<w:spacing w:after="120"/>',
      '<w:color w:val="595959"/><w:sz w:val="28"/><w:szCs w:val="28"/>',
      '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="11"/><w:qFormat/>',
    ) +
    paragraphStyle("Author", "Author", '<w:spacing w:after="40"/>', '<w:color w:val="404040"/>', '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/>') +
    paragraphStyle(
      "Date",
      "Date",
      '<w:pBdr><w:bottom w:val="single" w:sz="4" w:space="8" w:color="C8CDD3"/></w:pBdr><w:spacing w:after="360"/>',
      '<w:color w:val="595959"/>',
      '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/>',
    ) +
    paragraphStyle(
      "Quote",
      "Quote",
      '<w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="C8CDD3"/></w:pBdr><w:spacing w:after="100"/><w:ind w:left="284" w:right="284"/>',
      '<w:i/><w:iCs/><w:color w:val="404040"/>',
      '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="29"/><w:qFormat/>',
    ) +
    paragraphStyle(
      "SourceCode",
      "Source Code",
      '<w:pBdr><w:top w:val="single" w:sz="4" w:space="4" w:color="E1E4E8"/><w:left w:val="single" w:sz="4" w:space="4" w:color="E1E4E8"/>' +
        '<w:bottom w:val="single" w:sz="4" w:space="4" w:color="E1E4E8"/><w:right w:val="single" w:sz="4" w:space="4" w:color="E1E4E8"/></w:pBdr>' +
        '<w:shd w:val="clear" w:color="auto" w:fill="F6F8FA"/><w:wordWrap w:val="0"/><w:spacing w:before="60" w:after="200" w:line="240" w:lineRule="auto"/><w:ind w:left="85" w:right="85"/>',
      `${MONO_FONTS}<w:color w:val="24292E"/><w:sz w:val="18"/><w:szCs w:val="18"/>`,
      '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/>',
    ) +
    paragraphStyle("Compact", "Compact", '<w:spacing w:before="20" w:after="20"/>', "", '<w:basedOn w:val="Normal"/><w:qFormat/>') +
    paragraphStyle(
      "ListParagraph",
      "List Paragraph",
      '<w:spacing w:after="60"/><w:ind w:left="720"/>',
      "",
      '<w:basedOn w:val="Normal"/><w:uiPriority w:val="34"/><w:qFormat/>',
    ) +
    paragraphStyle("DefinitionTerm", "Definition Term", '<w:keepNext/><w:spacing w:after="20"/>', "<w:b/><w:bCs/>", '<w:basedOn w:val="Normal"/><w:next w:val="Definition"/>') +
    paragraphStyle("Definition", "Definition", '<w:ind w:left="567"/>', "", '<w:basedOn w:val="Normal"/>') +
    paragraphStyle("FootnoteText", "footnote text", '<w:spacing w:after="40" w:line="240" w:lineRule="auto"/>', '<w:sz w:val="18"/><w:szCs w:val="18"/>', '<w:basedOn w:val="Normal"/><w:uiPriority w:val="99"/>') +
    paragraphStyle("Footer", "footer", `<w:tabs><w:tab w:val="center" w:pos="${Math.round(textWidth / 2)}"/><w:tab w:val="right" w:pos="${textWidth}"/></w:tabs><w:spacing w:after="0" w:line="240" w:lineRule="auto"/>`, '<w:color w:val="7F7F7F"/><w:sz w:val="18"/><w:szCs w:val="18"/>', '<w:basedOn w:val="Normal"/><w:uiPriority w:val="99"/>') +
    paragraphStyle("Figure", "Figure", '<w:keepNext/><w:spacing w:before="120" w:after="160"/><w:jc w:val="center"/>', "", '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/>') +
    paragraphStyle("TOCHeading", "TOC Heading", "", "", '<w:basedOn w:val="Heading1"/><w:next w:val="Normal"/><w:uiPriority w:val="39"/>') +
    tocs +
    // Character styles
    '<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/><w:unhideWhenUsed/></w:style>' +
    `<w:style w:type="character" w:customStyle="1" w:styleId="VerbatimChar"><w:name w:val="Verbatim Char"/><w:basedOn w:val="DefaultParagraphFont"/><w:rPr>${MONO_FONTS}<w:color w:val="24292E"/><w:sz w:val="20"/><w:szCs w:val="20"/><w:shd w:val="clear" w:color="auto" w:fill="EFF1F3"/></w:rPr></w:style>` +
    `<w:style w:type="character" w:customStyle="1" w:styleId="Keyboard"><w:name w:val="Keyboard"/><w:basedOn w:val="DefaultParagraphFont"/><w:rPr>${MONO_FONTS}<w:sz w:val="19"/><w:szCs w:val="19"/><w:bdr w:val="single" w:sz="4" w:space="0" w:color="BFC5CC"/><w:shd w:val="clear" w:color="auto" w:fill="F6F8FA"/></w:rPr></w:style>` +
    '<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:basedOn w:val="DefaultParagraphFont"/><w:uiPriority w:val="99"/><w:unhideWhenUsed/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>' +
    '<w:style w:type="character" w:styleId="FootnoteReference"><w:name w:val="footnote reference"/><w:basedOn w:val="DefaultParagraphFont"/><w:uiPriority w:val="99"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style>' +
    // Tables and numbering
    '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:unhideWhenUsed/>' +
    '<w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>' +
    '<w:style w:type="table" w:customStyle="1" w:styleId="MarkdownTable"><w:name w:val="Markdown Table"/><w:basedOn w:val="TableNormal"/><w:uiPriority w:val="59"/>' +
    '<w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr>' +
    '<w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="BFC5CC"/><w:left w:val="single" w:sz="4" w:space="0" w:color="BFC5CC"/>' +
    '<w:bottom w:val="single" w:sz="4" w:space="0" w:color="BFC5CC"/><w:right w:val="single" w:sz="4" w:space="0" w:color="BFC5CC"/>' +
    '<w:insideH w:val="single" w:sz="4" w:space="0" w:color="BFC5CC"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="BFC5CC"/></w:tblBorders>' +
    '<w:tblCellMar><w:top w:w="57" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="57" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>' +
    '<w:style w:type="numbering" w:default="1" w:styleId="NoList"><w:name w:val="No List"/><w:uiPriority w:val="99"/><w:semiHidden/><w:unhideWhenUsed/></w:style>' +
    "</w:styles>"
  );
}
