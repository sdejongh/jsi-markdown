/**
 * Rasterise an inline SVG (a Mermaid diagram) to PNG. Mermaid styles its nodes with CSS
 * custom properties set on the root `style` attribute (kept here) and may use `foreignObject`,
 * which many e-readers cannot draw; a PNG is shown everywhere.
 * Returns null whenever the host cannot do it (no canvas, tainted canvas...),
 * so the caller keeps the inline SVG.
 */
const SVG_NS = "http://www.w3.org/2000/svg";

export interface RasterImage {
  bytes: Uint8Array;
  /** Size in CSS pixels (the PNG has `scale` times more pixels). */
  width: number;
  height: number;
}

function svgSize(svg: SVGElement): { width: number; height: number } | null {
  const viewBox = svg
    .getAttribute("viewBox")
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
  if (viewBox && viewBox.length === 4 && viewBox[2] > 0 && viewBox[3] > 0) return { width: viewBox[2], height: viewBox[3] };
  const width = parseFloat(svg.getAttribute("width") ?? "");
  const height = parseFloat(svg.getAttribute("height") ?? "");
  return width > 0 && height > 0 ? { width, height } : null;
}

export async function rasterizeSvg(svg: SVGElement, scale = 2): Promise<RasterImage | null> {
  try {
    if (typeof URL.createObjectURL !== "function" || typeof Image === "undefined") return null;
    const size = svgSize(svg);
    if (!size) return null;
    const maxSide = 8192;
    const factor = Math.min(scale, maxSide / Math.max(size.width, size.height));
    const clone = svg.cloneNode(true) as SVGElement;
    clone.setAttribute("xmlns", SVG_NS);
    clone.setAttribute("width", String(size.width));
    clone.setAttribute("height", String(size.height));
    const xml = new XMLSerializer().serializeToString(clone);
    const url = URL.createObjectURL(new Blob([xml], { type: "image/svg+xml;charset=utf-8" }));
    try {
      const image = new Image();
      image.decoding = "sync";
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("timeout")), 8000);
        image.onload = () => {
          clearTimeout(timer);
          resolve();
        };
        image.onerror = () => {
          clearTimeout(timer);
          reject(new Error("decode failed"));
        };
        image.src = url;
      });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(size.width * factor));
      canvas.height = Math.max(1, Math.round(size.height * factor));
      const context = canvas.getContext("2d");
      if (!context) return null;
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) return null;
      return { bytes: new Uint8Array(await blob.arrayBuffer()), width: Math.round(size.width), height: Math.round(size.height) };
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return null; // SecurityError (tainted canvas), decode failure, no canvas...
  }
}
