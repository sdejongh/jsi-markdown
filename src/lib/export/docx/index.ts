/** Word (DOCX) exporter. CONTRACT: `exportDocx`. */
import type { BinaryExporter, ExportContext } from "../types";
import { canvasRasterizer, mermaidRenderer } from "../model/canvas";
import { prepareDocument, type PrepareDeps } from "../model/prepare";
import { writeDocx } from "./writer";

/** `exportDocx` with injectable rasteriser / diagram renderer (tests, headless tooling). */
export async function exportDocxWith(context: ExportContext, deps: PrepareDeps): Promise<Uint8Array> {
  return writeDocx(await prepareDocument(context, deps));
}

export const exportDocx: BinaryExporter = (context) =>
  exportDocxWith(context, { rasterizer: canvasRasterizer, renderDiagram: mermaidRenderer });
