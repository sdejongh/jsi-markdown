/**
 * Asynchronous resource pass over the model: loads images through the export
 * context, rasterises SVG / WebP (and Mermaid diagrams) to PNG, and fills the
 * `resolved` fields. Never throws: anything that fails degrades to alt text
 * (images) or to the diagram source (diagrams).
 */
import type { LoadedImage } from "../types";
import type { Block, Inline, ResolvedImage } from "./types";

/** Turns SVG markup or a bitmap the office formats do not support into a PNG. */
export interface Rasterizer {
  /**
   * `width`/`height`: the CSS pixel size to render at (the PNG may be larger, e.g. 2x).
   * Resolves to null when the image cannot be rasterised.
   */
  rasterize(input: { svg: string } | { bytes: Uint8Array; mime: string }, width: number, height: number): Promise<Uint8Array | null>;
}

/** Renders a Mermaid source to static SVG markup (no CSS variables, no foreignObject). */
export type DiagramRenderer = (source: string) => Promise<string | null>;

export interface ResourceDeps {
  loadImage(src: string): Promise<LoadedImage | null>;
  rasterizer: Rasterizer | null;
  renderDiagram: DiagramRenderer | null;
}

const MAX_SIDE = 4000;

// --- Image headers --------------------------------------------------------------

/** Detect PNG/JPEG/GIF/WebP/SVG from the bytes. */
export function sniffMime(bytes: Uint8Array): string | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return "image/gif";
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[8] === 0x57 && bytes[9] === 0x45) return "image/webp";
  const head = new TextDecoder().decode(bytes.subarray(0, 512)).trimStart();
  if (/^(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*(?:<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(head)) return "image/svg+xml";
  return null;
}

/** Intrinsic pixel size from a PNG, JPEG or GIF header, or null. */
export function imageSize(bytes: Uint8Array, mime: string): { width: number; height: number } | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  try {
    if (mime === "image/png" && bytes.length >= 24) return { width: view.getUint32(16), height: view.getUint32(20) };
    if (mime === "image/gif" && bytes.length >= 10) return { width: view.getUint16(6, true), height: view.getUint16(8, true) };
    if (mime === "image/jpeg") {
      let pos = 2;
      while (pos + 9 < bytes.length) {
        if (bytes[pos] !== 0xff) {
          pos++;
          continue;
        }
        const marker = bytes[pos + 1];
        if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0xff) {
          pos += marker === 0xff ? 1 : 2;
          continue;
        }
        const length = view.getUint16(pos + 2);
        // SOF0..SOF15 except DHT (C4), JPG (C8) and DAC (CC).
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
          return { width: view.getUint16(pos + 7), height: view.getUint16(pos + 5) };
        }
        pos += 2 + length;
      }
    }
  } catch {
    return null;
  }
  return null;
}

/** CSS pixel size of SVG markup from width/height or the viewBox (default 300x150). */
export function svgSize(svg: string): { width: number; height: number } {
  const open = /<svg\b[^>]*>/i.exec(svg)?.[0] ?? "";
  const read = (name: string) => {
    const value = new RegExp(`\\s${name}\\s*=\\s*["']\\s*([\\d.]+)\\s*(px)?\\s*["']`, "i").exec(open);
    return value ? Number.parseFloat(value[1]) : NaN;
  };
  let width = read("width");
  let height = read("height");
  const box = /\sviewBox\s*=\s*["']\s*([-\d.eE]+)[\s,]+([-\d.eE]+)[\s,]+([\d.eE]+)[\s,]+([\d.eE]+)\s*["']/i.exec(open);
  if (box) {
    const vw = Number.parseFloat(box[3]);
    const vh = Number.parseFloat(box[4]);
    if (vw > 0 && vh > 0) {
      if (!(width > 0) && !(height > 0)) {
        width = vw;
        height = vh;
      } else if (!(height > 0)) height = (width * vh) / vw;
      else if (!(width > 0)) width = (height * vw) / vh;
    }
  }
  if (!(width > 0) || !(height > 0)) return { width: 300, height: 150 };
  return { width, height };
}

/** Give the root `<svg>` explicit pixel dimensions (some engines need them to rasterise). */
export function withExplicitSize(svg: string, width: number, height: number): string {
  return svg.replace(/<svg\b[^>]*>/i, (open) => {
    let out = open.replace(/\s(?:width|height)\s*=\s*("[^"]*"|'[^']*')/gi, "");
    if (!/\sxmlns\s*=/.test(out)) out = out.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
    return out.replace(/^<svg/i, `<svg width="${round(width)}" height="${round(height)}"`);
  });
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function clampSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  return { width: Math.max(1, width * scale), height: Math.max(1, height * scale) };
}

// --- Resolution -------------------------------------------------------------------

/** Decode a `data:` URI (base64 or percent-encoded), or null. */
export function decodeDataUri(src: string): LoadedImage | null {
  const match = /^data:([\w.+-]+\/[\w.+-]+)?((?:;[\w-]+=[\w.-]+)*)(;base64)?,(.*)$/is.exec(src);
  if (!match) return null;
  try {
    let bytes: Uint8Array;
    if (match[3]) {
      const binary = atob(match[4].replace(/\s+/g, ""));
      bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    } else {
      bytes = new TextEncoder().encode(decodeURIComponent(match[4]));
    }
    return { bytes, mime: (match[1] ?? "").toLowerCase(), width: 0, height: 0 };
  } catch {
    return null;
  }
}

async function rasterSvg(svg: string, deps: ResourceDeps): Promise<ResolvedImage | null> {
  if (!deps.rasterizer) return null;
  const size = clampSize(...(Object.values(svgSize(svg)) as [number, number]));
  try {
    const png = await deps.rasterizer.rasterize({ svg: withExplicitSize(svg, size.width, size.height) }, size.width, size.height);
    return png ? { bytes: png, mime: "image/png", width: size.width, height: size.height } : null;
  } catch {
    return null;
  }
}

/** Resolve a loaded image to an embeddable one. */
export async function resolveLoaded(image: LoadedImage, deps: ResourceDeps): Promise<ResolvedImage | null> {
  const mime = sniffMime(image.bytes) ?? image.mime;
  if (mime === "image/svg+xml") return rasterSvg(new TextDecoder().decode(image.bytes), deps);
  if (mime === "image/png" || mime === "image/jpeg" || mime === "image/gif") {
    const header = imageSize(image.bytes, mime);
    const width = image.width > 0 ? image.width : (header?.width ?? 0);
    const height = image.height > 0 ? image.height : (header?.height ?? 0);
    if (width > 0 && height > 0) return { bytes: image.bytes, mime, width, height };
    return null;
  }
  // WebP, BMP, AVIF...: convert to PNG when a rasteriser is available.
  if (!deps.rasterizer || !(image.width > 0 && image.height > 0)) return null;
  const size = clampSize(image.width, image.height);
  try {
    const png = await deps.rasterizer.rasterize({ bytes: image.bytes, mime }, size.width, size.height);
    return png ? { bytes: png, mime: "image/png", width: size.width, height: size.height } : null;
  } catch {
    return null;
  }
}

function collectImages(blocks: Block[], images: Extract<Inline, { type: "image" }>[], diagrams: Extract<Block, { type: "diagram" }>[]): void {
  const inlines = (list: Inline[]) => {
    for (const inline of list) {
      if (inline.type === "image") images.push(inline);
      else if (inline.type === "link") inlines(inline.children);
      else if (inline.type === "footnote") collectImages(inline.blocks, images, diagrams);
    }
  };
  for (const block of blocks) {
    switch (block.type) {
      case "heading":
      case "paragraph":
        inlines(block.inlines);
        break;
      case "list":
        for (const item of block.items) collectImages(item.blocks, images, diagrams);
        break;
      case "deflist":
        for (const item of block.items) {
          inlines(item.term);
          for (const def of item.definitions) collectImages(def, images, diagrams);
        }
        break;
      case "quote":
        collectImages(block.blocks, images, diagrams);
        break;
      case "callout":
        inlines(block.title);
        collectImages(block.blocks, images, diagrams);
        break;
      case "table":
        for (const row of block.rows) for (const cell of row) inlines(cell.inlines);
        break;
      case "diagram":
        diagrams.push(block);
        break;
      default:
        break;
    }
  }
}

/** Fill every `resolved` field of the model (deduplicated by source). */
export async function resolveResources(blocks: Block[], deps: ResourceDeps): Promise<void> {
  const images: Extract<Inline, { type: "image" }>[] = [];
  const diagrams: Extract<Block, { type: "diagram" }>[] = [];
  collectImages(blocks, images, diagrams);

  const bySrc = new Map<string, Promise<ResolvedImage | null>>();
  const load = (src: string) => {
    let job = bySrc.get(src);
    if (!job) {
      const inline = decodeDataUri(src);
      job = (inline ? Promise.resolve(inline) : deps.loadImage(src))
        .then((loaded) => (loaded ? resolveLoaded(loaded, deps) : null))
        .catch(() => null);
      bySrc.set(src, job);
    }
    return job;
  };
  await Promise.all(
    images.map(async (image) => {
      image.resolved = await load(image.src);
    }),
  );
  // Diagrams one at a time: Mermaid rendering is not meant to run concurrently.
  for (const diagram of diagrams) {
    try {
      if (diagram.svg === null && deps.renderDiagram) diagram.svg = await deps.renderDiagram(diagram.source);
      diagram.resolved = diagram.svg ? await rasterSvg(diagram.svg, deps) : null;
    } catch {
      diagram.resolved = null;
    }
  }
}
