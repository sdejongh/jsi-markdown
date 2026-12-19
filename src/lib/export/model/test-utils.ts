/** Helpers shared by the office exporter unit tests. */
import { unzipSync } from "fflate";
import { renderMarkdown } from "../../markdown/index";
import { buildBlocks } from "./build";
import { prepareDocument, type PrepareDeps } from "./prepare";
import type { Rasterizer } from "./resources";
import { SAMPLE_PNG_BASE64, sampleContext } from "./sample";
import type { Block, OfficeDocument } from "./types";

export const PNG_BYTES = Uint8Array.from(atob(SAMPLE_PNG_BASE64), (c) => c.charCodeAt(0));

/** Rasteriser double: records calls, returns a fixed PNG. */
export function fakeRasterizer(): Rasterizer & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async rasterize(input) {
      calls.push("svg" in input ? input.svg : input.mime);
      return PNG_BYTES;
    },
  };
}

export const FAKE_DIAGRAM_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90"><text x="10" y="40">diagram</text></svg>';

export function fakeDeps(): PrepareDeps & { rasterizer: ReturnType<typeof fakeRasterizer> } {
  return { rasterizer: fakeRasterizer(), renderDiagram: async () => FAKE_DIAGRAM_SVG };
}

/** Markdown -> model blocks (no resource resolution). */
export async function blocksFor(markdown: string): Promise<Block[]> {
  const result = await renderMarkdown(markdown, { mathOutput: "mathml", sourceMap: false, resolveUrl: null });
  const doc = new DOMParser().parseFromString(`<!DOCTYPE html><html><body>${result.html}</body></html>`, "text/html");
  return buildBlocks(doc.body);
}

export async function documentFor(markdown?: string, overrides = {}): Promise<OfficeDocument> {
  return prepareDocument(sampleContext(markdown, overrides), fakeDeps());
}

export function unzip(bytes: Uint8Array): Record<string, Uint8Array> {
  return unzipSync(bytes);
}

export function text(bytes: Uint8Array | undefined): string {
  if (!bytes) throw new Error("missing part");
  return new TextDecoder().decode(bytes);
}

/** Parse XML strictly; throws with the parser message when not well-formed. */
export function parseXml(xml: string): Document {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const error = doc.getElementsByTagName("parsererror")[0];
  if (error) throw new Error(`XML not well-formed: ${error.textContent}`);
  return doc;
}

/** Elements by qualified name (`w:p`, `text:h`...). */
export function all(doc: Document | Element, qname: string): Element[] {
  return Array.from(doc.getElementsByTagName(qname));
}
