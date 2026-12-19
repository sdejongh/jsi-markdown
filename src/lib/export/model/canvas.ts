/**
 * Browser implementations of the resource hooks: a canvas rasteriser (SVG and
 * unsupported bitmaps -> PNG at 2x) and a Mermaid renderer configured for
 * static output. Not covered by jsdom (no canvas): see `resources.ts` for the
 * interfaces and the tests' doubles.
 */
import type { DiagramRenderer, Rasterizer } from "./resources";

const SCALE = 2;
/** Upper bound of the canvas area (most engines refuse ~16M+ pixels). */
const MAX_PIXELS = 12_000_000;

function loadImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image decode failed"));
    img.src = url;
  });
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

function canvasToPng(canvas: HTMLCanvasElement): Promise<Uint8Array | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => {
        if (!blob) return resolve(null);
        blob.arrayBuffer().then(
          (buffer) => resolve(new Uint8Array(buffer)),
          () => resolve(null),
        );
      }, "image/png");
    } catch {
      // SecurityError: tainted canvas.
      resolve(null);
    }
  });
}

/**
 * Rasterises through an `<img>` loaded from a `data:` URL (not a blob URL: some
 * engines taint the canvas for blob-URL SVGs) drawn onto a white canvas.
 */
export const canvasRasterizer: Rasterizer = {
  async rasterize(input, width, height) {
    if (typeof document === "undefined") return null;
    const url =
      "svg" in input
        ? `data:image/svg+xml;base64,${toBase64(new TextEncoder().encode(input.svg))}`
        : `data:${input.mime};base64,${toBase64(input.bytes)}`;
    let img: HTMLImageElement;
    try {
      img = await loadImageElement(url);
    } catch {
      return null;
    }
    let scale = SCALE;
    while (scale > 1 && width * height * scale * scale > MAX_PIXELS) scale -= 0.5;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    if ("svg" in input) {
      // Office applications show transparent areas on white anyway; an opaque
      // background avoids black backgrounds in some viewers.
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    try {
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    } catch {
      return null;
    }
    return canvasToPng(canvas);
  },
};

type MermaidApi = typeof import("mermaid").default;
let mermaidModule: Promise<MermaidApi> | null = null;
let counter = 0;

/**
 * Mermaid rendering for exports: light theme and `output.cssVariables: false`
 * so that the SVG carries concrete colours (no `var()` / relative colours that
 * rasterisers and office suites do not understand). Sanitised like the preview's.
 */
export const mermaidRenderer: DiagramRenderer = async (source) => {
  mermaidModule ??= import("mermaid").then((m) => m.default);
  const mermaid = await mermaidModule;
  const { sanitizeSvg } = await import("../../markdown/sanitize");
  const result = await mermaid.render(`jsi-export-mermaid-${++counter}`, source, {
    config: { securityLevel: "strict", theme: "default", output: { cssVariables: false } },
  });
  return toXml(sanitizeSvg(result.svg));
};

/**
 * DOMPurify serialises as HTML (`&nbsp;`, unclosed void elements), but an SVG
 * image must be well-formed XML: re-serialise the sanitised tree with XMLSerializer.
 */
export function toXml(svgMarkup: string): string | null {
  const doc = new DOMParser().parseFromString(`<!DOCTYPE html><html><body>${svgMarkup}</body></html>`, "text/html");
  const svg = doc.body.querySelector("svg");
  return svg ? new XMLSerializer().serializeToString(svg) : null;
}
