/** OpenDocument Text (ODT) exporter. CONTRACT: `exportOdt`. */
import type { BinaryExporter, ExportContext } from "../types";
import { canvasRasterizer, mermaidRenderer } from "../model/canvas";
import { prepareDocument, type PrepareDeps } from "../model/prepare";
import { writeOdt } from "./writer";

/** `exportOdt` with injectable rasteriser / diagram renderer (tests, headless tooling). */
export async function exportOdtWith(context: ExportContext, deps: PrepareDeps): Promise<Uint8Array> {
  return writeOdt(await prepareDocument(context, deps));
}

export const exportOdt: BinaryExporter = (context) =>
  exportOdtWith(context, { rasterizer: canvasRasterizer, renderDiagram: mermaidRenderer });
