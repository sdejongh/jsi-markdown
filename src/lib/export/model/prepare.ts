/** ExportContext -> fully resolved document model, shared by the DOCX and ODT exporters. */
import type { PdfOptions } from "../../core/types";
import type { ExportContext } from "../types";
import { buildBlocks } from "./build";
import type { DiagramRenderer, Rasterizer } from "./resources";
import { resolveResources } from "./resources";
import type { DocumentMeta, OfficeDocument, PageSetup } from "./types";

export interface PrepareDeps {
  rasterizer: Rasterizer | null;
  renderDiagram: DiagramRenderer | null;
}

const PAGE_SIZES: Record<PdfOptions["pageSize"], [number, number]> = {
  A4: [210, 297],
  A5: [148, 210],
  A3: [297, 420],
  Letter: [215.9, 279.4],
  Legal: [215.9, 355.6],
};

const DEFAULT_MARGIN_MM = 25;

function margin(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100 ? value : DEFAULT_MARGIN_MM;
}

export function pageSetup(pdf: Partial<PdfOptions> | undefined): PageSetup {
  const size = PAGE_SIZES[pdf?.pageSize ?? "A4"] ?? PAGE_SIZES.A4;
  const landscape = pdf?.landscape === true;
  const [w, h] = landscape ? [size[1], size[0]] : size;
  return {
    widthMm: w,
    heightMm: h,
    landscape,
    marginTopMm: margin(pdf?.marginTop),
    marginRightMm: margin(pdf?.marginRight),
    marginBottomMm: margin(pdf?.marginBottom),
    marginLeftMm: margin(pdf?.marginLeft),
  };
}

function stringValue(value: unknown): string | null {
  if (typeof value === "string" && value.trim() !== "") return value.trim();
  if (typeof value === "number") return String(value);
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  if (Array.isArray(value)) {
    const parts = value.map(stringValue).filter((v): v is string => v !== null);
    return parts.length > 0 ? parts.join(", ") : null;
  }
  return null;
}

export function documentMeta(context: ExportContext, created = new Date()): DocumentMeta {
  const fm = context.frontMatter ?? {};
  return {
    title: context.title,
    author: context.author ?? stringValue(fm.author),
    date: context.date ?? stringValue(fm.date),
    lang: context.lang || "en",
    titleBlock: stringValue(fm.title) !== null,
    subtitle: stringValue(fm.subtitle) ?? stringValue(fm.description),
    created,
  };
}

/** Render the Markdown, convert it to the model and resolve its resources. */
export async function prepareDocument(context: ExportContext, deps: PrepareDeps): Promise<OfficeDocument> {
  const { renderMarkdown } = await import("../../markdown/index");
  const result = await renderMarkdown(context.markdown, { mathOutput: "mathml", sourceMap: false, resolveUrl: null });
  // An inert document: images are not fetched, nothing is laid out.
  const parsed = new DOMParser().parseFromString(`<!DOCTYPE html><html><body>${result.html}</body></html>`, "text/html");
  const blocks = buildBlocks(parsed.body);
  await resolveResources(blocks, { loadImage: (src) => context.loadImage(src), ...deps });
  return { meta: documentMeta(context), page: pageSetup(context.options.pdf), blocks };
}
