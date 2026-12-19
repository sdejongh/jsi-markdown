/**
 * EPUB 3.3 exporter. One XHTML file per level-1 chapter, a nav document and an
 * NCX for older readers, images and diagrams as package resources, math as MathML.
 */
import { zipSync, type Zippable } from "fflate";
import { t } from "../i18n/index.svelte";
import type { OutlineItem } from "../core/types";
import { renderDocument } from "../markdown";
import { loadThemeCss, themeBackground } from "../themes";
import { rasterizeSvg } from "./epub-raster";
import type { ExportContext, LoadedImage } from "./types";

const XHTML_NS = "http://www.w3.org/1999/xhtml";
const EPUB_NS = "http://www.idpf.org/2007/ops";

/** Media types that are core media types of EPUB 3 (others cannot be shipped without a fallback). */
const IMAGE_EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/svg+xml": "svg",
};

interface Resource {
  href: string; // relative to the package document directory (OEBPS)
  mime: string;
  bytes: Uint8Array;
}

interface Chapter {
  file: string; // file name inside OEBPS/text
  title: string;
  nodes: Node[];
  ids: Set<string>;
  hasMath: boolean;
  hasSvg: boolean;
  xhtml: string;
}

interface NavNode {
  title: string;
  href: string;
  children: NavNode[];
}

export function escapeXml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Remove characters that are not allowed in XML 1.0. */
function xmlSafe(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "");
}

/** 128-bit non-cryptographic hash (cyrb128), as four 32-bit words. */
function hash128(text: string): number[] {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < text.length; i++) {
    const k = text.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  return [(h1 ^ h2 ^ h3 ^ h4) >>> 0, (h2 ^ h1) >>> 0, (h3 ^ h1) >>> 0, (h4 ^ h1) >>> 0];
}

/** A stable `urn:uuid:` identifier derived from the content (UUID layout, version 8 / custom). */
export function contentUuid(text: string): string {
  const hex = hash128(text)
    .map((w) => w.toString(16).padStart(8, "0"))
    .join("");
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `urn:uuid:${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

const encoder = new TextEncoder();

// --- DOM preparation ----------------------------------------------------------------------------

function stripDataAttributes(root: Element): void {
  for (const el of [root, ...Array.from(root.querySelectorAll("*"))]) {
    for (const attr of Array.from(el.attributes)) {
      if (attr.name.startsWith("data-")) el.removeAttribute(attr.name);
    }
  }
}

function replaceCheckboxes(root: HTMLElement): void {
  for (const box of Array.from(root.querySelectorAll<HTMLInputElement>("input[type=checkbox]"))) {
    const glyph = root.ownerDocument.createElement("span");
    glyph.className = "task-box";
    glyph.textContent = box.hasAttribute("checked") ? "\u2611" : "\u2610";
    box.replaceWith(glyph);
  }
}

class ResourceSet {
  readonly resources: Resource[] = [];
  #byImage = new Map<LoadedImage, string>();
  #counter = 0;

  /** Add an image, returning its href relative to OEBPS, or null when its type is not allowed in an EPUB. */
  addImage(image: LoadedImage): string | null {
    const extension = IMAGE_EXTENSIONS[image.mime];
    if (!extension) return null;
    const existing = this.#byImage.get(image);
    if (existing) return existing;
    const href = `images/img-${String(++this.#counter).padStart(3, "0")}.${extension}`;
    this.resources.push({ href, mime: image.mime, bytes: image.bytes });
    this.#byImage.set(image, href);
    return href;
  }

  addPng(bytes: Uint8Array, name: string): string {
    const href = `images/${name}-${String(++this.#counter).padStart(3, "0")}.png`;
    this.resources.push({ href, mime: "image/png", bytes });
    return href;
  }
}

async function processImages(root: HTMLElement, context: ExportContext, resources: ResourceSet): Promise<void> {
  await Promise.all(
    Array.from(root.querySelectorAll<HTMLImageElement>("img")).map(async (img) => {
      const src = (img.getAttribute("src") ?? "").trim();
      const loaded = src ? await context.loadImage(src) : null;
      const href = loaded ? resources.addImage(loaded) : null;
      for (const name of ["srcset", "sizes", "loading", "decoding", "crossorigin", "referrerpolicy"]) img.removeAttribute(name);
      if (!href) {
        const note = root.ownerDocument.createElement("span");
        note.className = "image-missing";
        note.textContent = img.getAttribute("alt") ?? "";
        img.replaceWith(note);
        return;
      }
      img.setAttribute("src", `../${href}`);
      if (!img.hasAttribute("alt")) img.setAttribute("alt", "");
    }),
  );
}

async function processDiagrams(root: HTMLElement, resources: ResourceSet): Promise<void> {
  for (const holder of Array.from(root.querySelectorAll<HTMLElement>(".mermaid-diagram"))) {
    const svg = holder.querySelector<SVGElement>(":scope > svg");
    if (!svg) continue;
    const raster = await rasterizeSvg(svg);
    if (!raster) continue; // keep the inline SVG
    const href = resources.addPng(raster.bytes, "diagram");
    const img = root.ownerDocument.createElement("img");
    img.setAttribute("src", `../${href}`);
    img.setAttribute("alt", t("export.epub.diagram"));
    img.setAttribute("width", String(raster.width));
    img.setAttribute("height", String(raster.height));
    holder.replaceChildren(img);
  }
}

function markFootnotes(root: HTMLElement): void {
  for (const link of root.querySelectorAll("sup.footnote-ref > a, a.footnote-ref")) {
    link.setAttributeNS(EPUB_NS, "epub:type", "noteref");
  }
  const section = root.querySelector("section.footnotes");
  if (section) {
    section.setAttributeNS(EPUB_NS, "epub:type", "footnotes");
    for (const item of section.querySelectorAll("li.footnote-item, li[id^='fn']")) {
      item.setAttributeNS(EPUB_NS, "epub:type", "footnote");
    }
  }
}

// --- Chapters -------------------------------------------------------------------------------------

function splitChapters(root: HTMLElement, context: ExportContext): Chapter[] {
  const children = Array.from(root.childNodes);
  const headings = children.filter((n) => n.nodeType === 1 && (n as Element).tagName === "H1").length;
  const chapters: Chapter[] = [];
  let current: Chapter | null = null;
  const start = (title: string): Chapter => {
    const chapter: Chapter = {
      file: `chapter-${String(chapters.length + 1).padStart(3, "0")}.xhtml`,
      title,
      nodes: [],
      ids: new Set(),
      hasMath: false,
      hasSvg: false,
      xhtml: "",
    };
    chapters.push(chapter);
    return chapter;
  };
  for (const node of children) {
    const isH1 = headings > 1 && node.nodeType === 1 && (node as Element).tagName === "H1";
    if (isH1) current = start((node.textContent ?? "").trim() || context.title);
    if (!current) current = start(context.title);
    current.nodes.push(node);
  }
  if (chapters.length === 0) start(context.title);
  return chapters;
}

function analyse(chapter: Chapter): void {
  for (const node of chapter.nodes) {
    if (node.nodeType !== 1) continue;
    const el = node as Element;
    if (el.id) chapter.ids.add(el.id);
    for (const child of Array.from(el.querySelectorAll("[id]"))) chapter.ids.add(child.id);
    if (el.localName === "math" || el.querySelector("math")) chapter.hasMath = true;
    if (el.localName === "svg" || el.querySelector("svg")) chapter.hasSvg = true;
  }
}

/** Point internal links across chapter files; drop links that cannot work in a package. */
function rewriteLinks(root: HTMLElement, chapters: Chapter[]): void {
  const owner = new Map<string, Chapter>();
  for (const chapter of chapters) for (const id of chapter.ids) if (!owner.has(id)) owner.set(id, chapter);
  for (const chapter of chapters) {
    for (const node of chapter.nodes) {
      if (node.nodeType !== 1) continue;
      const el = node as Element;
      const anchors = [...(el.localName === "a" ? [el] : []), ...Array.from(el.querySelectorAll("a"))];
      for (const a of anchors) {
        const href = a.getAttribute("href");
        if (href === null) continue;
        const unwrap = () => {
          if (a.parentNode) a.replaceWith(...Array.from(a.childNodes));
        };
        if (href.startsWith("#")) {
          let id = href.slice(1);
          try {
            id = decodeURIComponent(id);
          } catch {
            /* keep */
          }
          const target = owner.get(id);
          if (!target) unwrap();
          else a.setAttribute("href", target === chapter ? `#${href.slice(1)}` : `${target.file}#${href.slice(1)}`);
        } else if (!/^(?:https?:|mailto:|tel:)/i.test(href)) {
          unwrap(); // relative files, other schemes: nothing to link to inside the book
        } else {
          a.removeAttribute("target");
        }
      }
    }
  }
  void root;
}

function serialize(chapter: Chapter, context: ExportContext, scheme: string, document_: Document): string {
  const wrapper = document_.createElement("div");
  wrapper.className = "markdown-body";
  wrapper.setAttribute("data-scheme", scheme);
  wrapper.setAttributeNS("http://www.w3.org/2000/xmlns/", "xmlns:epub", EPUB_NS); // keeps the `epub:` prefix in the output
  for (const node of chapter.nodes) wrapper.appendChild(node);
  const body = new XMLSerializer().serializeToString(wrapper).replace(` xmlns="${XHTML_NS}"`, "");
  return xhtmlPage(chapter.title, context, body);
}

function xhtmlPage(title: string, context: ExportContext, body: string, bodyClass = ""): string {
  const lang = escapeXml(context.lang);
  return xmlSafe(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="${XHTML_NS}" xmlns:epub="${EPUB_NS}" lang="${lang}" xml:lang="${lang}">
<head>
<meta charset="utf-8" />
<title>${escapeXml(title)}</title>
<link rel="stylesheet" type="text/css" href="../styles/style.css" />
</head>
<body${bodyClass ? ` class="${bodyClass}"` : ""}>
${body}
</body>
</html>
`);
}

function titlePage(context: ExportContext): string {
  const parts = [`<section class="title-page" epub:type="titlepage">`, `<h1 class="book-title">${escapeXml(context.title)}</h1>`];
  if (context.author) parts.push(`<p class="book-author">${escapeXml(context.author)}</p>`);
  if (context.date) parts.push(`<p class="book-date">${escapeXml(context.date)}</p>`);
  parts.push("</section>");
  return xhtmlPage(context.title, context, parts.join("\n"), "title-body");
}

// --- Navigation ------------------------------------------------------------------------------------

function buildNavTree(outline: OutlineItem[], hrefOf: (id: string) => string | null, fallback: NavNode): NavNode[] {
  const roots: NavNode[] = [];
  const stack: { level: number; node: NavNode }[] = [];
  for (const item of outline) {
    const href = hrefOf(item.id);
    if (!href || !item.text.trim()) continue;
    const node: NavNode = { title: item.text.trim(), href, children: [] };
    while (stack.length && stack[stack.length - 1].level >= item.level) stack.pop();
    if (stack.length) stack[stack.length - 1].node.children.push(node);
    else roots.push(node);
    stack.push({ level: item.level, node });
  }
  return roots.length ? roots : [fallback];
}

function navList(nodes: NavNode[], indent: string): string {
  const items = nodes.map((n) => {
    const inner = n.children.length ? `\n${navList(n.children, indent + "  ")}\n${indent}` : "";
    return `${indent}  <li><a href="${escapeXml(n.href)}">${escapeXml(n.title)}</a>${inner}</li>`;
  });
  return `${indent}<ol>\n${items.join("\n")}\n${indent}</ol>`;
}

function navDocument(context: ExportContext, tree: NavNode[], landmarks: { titlepage: string | null; body: string }): string {
  const lang = escapeXml(context.lang);
  const landmarkItems = [
    landmarks.titlepage ? `<li><a epub:type="titlepage" href="${landmarks.titlepage}">${escapeXml(context.title)}</a></li>` : "",
    `<li><a epub:type="bodymatter" href="${landmarks.body}">${escapeXml(context.title)}</a></li>`,
  ]
    .filter(Boolean)
    .join("\n");
  return xmlSafe(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="${XHTML_NS}" xmlns:epub="${EPUB_NS}" lang="${lang}" xml:lang="${lang}">
<head>
<meta charset="utf-8" />
<title>${escapeXml(t("export.epub.contents"))}</title>
<link rel="stylesheet" type="text/css" href="styles/style.css" />
</head>
<body>
<nav epub:type="toc" id="toc">
<h1>${escapeXml(t("export.epub.contents"))}</h1>
${navList(tree, "")}
</nav>
<nav epub:type="landmarks" id="landmarks" hidden="hidden">
<h2>${escapeXml(t("export.epub.landmarks"))}</h2>
<ol>
${landmarkItems}
</ol>
</nav>
</body>
</html>
`);
}

function ncxPoints(nodes: NavNode[], counter: { n: number }, indent: string): string {
  return nodes
    .map((node) => {
      const n = ++counter.n;
      const children = node.children.length ? `\n${ncxPoints(node.children, counter, indent + "  ")}` : "";
      return `${indent}<navPoint id="np-${n}" playOrder="${n}">
${indent}  <navLabel><text>${escapeXml(node.title)}</text></navLabel>
${indent}  <content src="${escapeXml(node.href)}" />${children}
${indent}</navPoint>`;
    })
    .join("\n");
}

function ncxDocument(context: ExportContext, uid: string, tree: NavNode[]): string {
  return xmlSafe(`<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1" xml:lang="${escapeXml(context.lang)}">
<head>
<meta name="dtb:uid" content="${escapeXml(uid)}" />
<meta name="dtb:depth" content="${depthOf(tree)}" />
<meta name="dtb:totalPageCount" content="0" />
<meta name="dtb:maxPageNumber" content="0" />
</head>
<docTitle><text>${escapeXml(context.title)}</text></docTitle>
${context.author ? `<docAuthor><text>${escapeXml(context.author)}</text></docAuthor>\n` : ""}<navMap>
${ncxPoints(tree, { n: 0 }, "  ")}
</navMap>
</ncx>
`);
}

function depthOf(nodes: NavNode[]): number {
  return nodes.length ? 1 + Math.max(...nodes.map((n) => depthOf(n.children))) : 0;
}

// --- Style -----------------------------------------------------------------------------------------

/** Theme CSS adapted for e-readers: fluid layout, no fixed widths, the page colour left to the reader. */
function epubCss(themeCss: string, context: ExportContext): string {
  const darkOnly = context.scheme === "dark";
  const background = themeBackground(context.themeId, context.scheme);
  return `${themeCss}

/* --- e-reader adaptation --- */
html,body{margin:0;padding:0${darkOnly ? `;background:${background}` : ""}}
.markdown-body{max-width:none;min-height:0;margin:0;padding:0;background:transparent;font-size:1em}
.markdown-body img,.markdown-body svg{max-width:100%;height:auto}
.markdown-body pre{white-space:pre-wrap;overflow-wrap:anywhere;overflow:visible}
.markdown-body pre>code{white-space:pre-wrap}
.markdown-body table{max-width:100%;display:table}
.markdown-body ul.contains-task-list{list-style:none;padding-left:0}
.markdown-body .task-box{margin-right:.4em}
.markdown-body .math-block{display:block;text-align:center;margin:1em 0}
.markdown-body math{font-size:1.05em}
.markdown-body .mermaid-diagram{display:block;text-align:center;margin:1em 0}
.markdown-body .mermaid-diagram img{height:auto}
.markdown-body .image-missing{font-style:italic;color:var(--md-muted,inherit)}
.markdown-body .markdown-alert svg.octicon{width:1em;height:1em}
.title-body{text-align:center}
.title-page{margin:25% 5% 0}
.title-page .book-title{font-size:2em;margin:0 0 1em;border:0}
.title-page .book-author{font-size:1.2em;margin:.3em 0}
.title-page .book-date{opacity:.7;margin:.3em 0}
`;
}

// --- Package ---------------------------------------------------------------------------------------

function opfDocument(
  context: ExportContext,
  uid: string,
  modified: string,
  chapters: Chapter[],
  titlePageFile: string | null,
  resources: Resource[],
): string {
  const lang = escapeXml(context.lang);
  const dateMatch = /^(\d{4}(?:-\d{2}(?:-\d{2})?)?)(?:$|T)/.exec(context.date ?? "");
  const manifest: string[] = [
    `<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav" />`,
    `<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml" />`,
    `<item id="style" href="styles/style.css" media-type="text/css" />`,
  ];
  const spine: string[] = [];
  if (titlePageFile) {
    manifest.push(`<item id="titlepage" href="text/${titlePageFile}" media-type="application/xhtml+xml" />`);
    spine.push(`<itemref idref="titlepage" />`);
  }
  for (const [index, chapter] of chapters.entries()) {
    const id = `ch${index + 1}`;
    const properties = [chapter.hasMath ? "mathml" : "", chapter.hasSvg ? "svg" : ""].filter(Boolean).join(" ");
    manifest.push(
      `<item id="${id}" href="text/${chapter.file}" media-type="application/xhtml+xml"${properties ? ` properties="${properties}"` : ""} />`,
    );
    spine.push(`<itemref idref="${id}" />`);
  }
  for (const [index, resource] of resources.entries()) {
    manifest.push(`<item id="res${index + 1}" href="${escapeXml(resource.href)}" media-type="${resource.mime}" />`);
  }
  return xmlSafe(`<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="pub-id" xml:lang="${lang}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="pub-id">${escapeXml(uid)}</dc:identifier>
<dc:title>${escapeXml(context.title)}</dc:title>
<dc:language>${lang}</dc:language>
${context.author ? `<dc:creator>${escapeXml(context.author)}</dc:creator>\n` : ""}${dateMatch ? `<dc:date>${dateMatch[1]}</dc:date>\n` : ""}<meta property="dcterms:modified">${modified}</meta>
</metadata>
<manifest>
${manifest.join("\n")}
</manifest>
<spine toc="ncx">
${spine.join("\n")}
</spine>
</package>
`);
}

const CONTAINER_XML = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles>
<rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml" />
</rootfiles>
</container>
`;

export async function exportEpub(context: ExportContext): Promise<Uint8Array> {
  const rendered = await renderDocument(context.markdown, {
    theme: context.scheme,
    mathOutput: "mathml",
    sourceMap: false,
    resolveUrl: null,
  });
  try {
    const root = rendered.element;
    const resources = new ResourceSet();
    stripDataAttributes(root);
    replaceCheckboxes(root);
    await processImages(root, context, resources);
    await processDiagrams(root, resources);
    markFootnotes(root);

    const chapters = splitChapters(root, context);
    chapters.forEach(analyse);
    rewriteLinks(root, chapters);

    const owner = new Map<string, Chapter>();
    for (const chapter of chapters) for (const id of chapter.ids) if (!owner.has(id)) owner.set(id, chapter);
    const hrefOf = (id: string): string | null => {
      const chapter = owner.get(id);
      return chapter ? `text/${chapter.file}#${id}` : null;
    };
    const tree = buildNavTree(rendered.outline, hrefOf, { title: context.title, href: `text/${chapters[0].file}`, children: [] });

    const document_ = root.ownerDocument;
    for (const chapter of chapters) chapter.xhtml = serialize(chapter, context, context.scheme, document_);

    const uid = contentUuid(`${context.title}\n${context.markdown}`);
    const modified = new Date().toISOString().replace(/\.\d+Z$/, "Z");
    const withTitlePage = context.author !== null || context.frontMatter?.title !== undefined || chapters.length > 1;
    const titlePageFile = withTitlePage ? "titlepage.xhtml" : null;

    const themeCss = await loadThemeCss(context.themeId);
    const nav = navDocument(context, tree, {
      titlepage: titlePageFile ? `text/${titlePageFile}` : null,
      body: `text/${chapters[0].file}`,
    });

    const archive: Zippable = {
      mimetype: [encoder.encode("application/epub+zip"), { level: 0 }],
      "META-INF/container.xml": encoder.encode(CONTAINER_XML),
      "OEBPS/content.opf": encoder.encode(opfDocument(context, uid, modified, chapters, titlePageFile, resources.resources)),
      "OEBPS/nav.xhtml": encoder.encode(nav),
      "OEBPS/toc.ncx": encoder.encode(ncxDocument(context, uid, tree)),
      "OEBPS/styles/style.css": encoder.encode(epubCss(themeCss, context)),
    };
    if (titlePageFile) archive[`OEBPS/text/${titlePageFile}`] = encoder.encode(titlePage(context));
    for (const chapter of chapters) archive[`OEBPS/text/${chapter.file}`] = encoder.encode(chapter.xhtml);
    for (const resource of resources.resources) {
      archive[`OEBPS/${resource.href}`] = [resource.bytes, { level: resource.mime === "image/svg+xml" ? 9 : 0 }];
    }
    return zipSync(archive, { mtime: new Date(modified) });
  } finally {
    rendered.dispose();
  }
}
