/**
 * Image loading for exports: mime sniffing, intrinsic size measurement and the
 * `loadImage` implementation of the export context.
 */
import { isAbsolute, resolvePath } from "../core/paths";
import { platform } from "../platform";
import type { LoadedImage } from "./types";

const REMOTE_TIMEOUT_MS = 10_000;
const MAX_REMOTE_BYTES = 32 * 1024 * 1024;

function startsWith(bytes: Uint8Array, signature: number[], offset = 0): boolean {
  if (bytes.length < offset + signature.length) return false;
  return signature.every((value, index) => bytes[offset + index] === value);
}

/** Detect the image type from the first bytes. Returns null when the data is not a known image. */
export function sniffMime(bytes: Uint8Array): string | null {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38])) return "image/gif";
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  if (startsWith(bytes, [0x42, 0x4d])) return "image/bmp";
  if (startsWith(bytes, [0x66, 0x74, 0x79, 0x70], 4)) {
    const brand = String.fromCharCode(...bytes.slice(8, 12));
    if (brand === "avif" || brand === "avis") return "image/avif";
  }
  if (startsWith(bytes, [0x00, 0x00, 0x01, 0x00])) return "image/x-icon";
  // SVG is text: look for an <svg element near the start (after an optional BOM, XML declaration, doctype, comments).
  const head = new TextDecoder("utf-8").decode(bytes.subarray(0, Math.min(bytes.length, 4096)));
  if (/<svg[\s>]/i.test(head)) return "image/svg+xml";
  return null;
}

function u16be(b: Uint8Array, o: number): number {
  return (b[o] << 8) | b[o + 1];
}
function u32be(b: Uint8Array, o: number): number {
  return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
}
function u32le(b: Uint8Array, o: number): number {
  return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
}
function u16le(b: Uint8Array, o: number): number {
  return b[o] | (b[o + 1] << 8);
}
function u24le(b: Uint8Array, o: number): number {
  return b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);
}

function cssLength(value: string | undefined | null): number {
  if (!value) return 0;
  const m = /^\s*([0-9]*\.?[0-9]+)\s*(px|pt|pc|mm|cm|in)?\s*$/i.exec(value);
  if (!m) return 0; // percentages, em, auto...
  const n = parseFloat(m[1]);
  switch ((m[2] ?? "px").toLowerCase()) {
    case "pt":
      return (n * 96) / 72;
    case "pc":
      return n * 16;
    case "mm":
      return (n * 96) / 25.4;
    case "cm":
      return (n * 96) / 2.54;
    case "in":
      return n * 96;
    default:
      return n;
  }
}

function measureSvg(bytes: Uint8Array): { width: number; height: number } {
  const text = new TextDecoder("utf-8").decode(bytes.subarray(0, Math.min(bytes.length, 8192)));
  const tag = /<svg\b[^>]*>/i.exec(text)?.[0] ?? "";
  const attr = (name: string): string | undefined =>
    new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(tag)?.slice(1).find((v) => v !== undefined);
  let width = cssLength(attr("width"));
  let height = cssLength(attr("height"));
  const viewBox = attr("viewBox")
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
  if (viewBox && viewBox.length === 4 && viewBox.every(Number.isFinite) && viewBox[2] > 0 && viewBox[3] > 0) {
    if (!width && !height) {
      width = viewBox[2];
      height = viewBox[3];
    } else if (!width) width = (height * viewBox[2]) / viewBox[3];
    else if (!height) height = (width * viewBox[3]) / viewBox[2];
  }
  return { width: Math.round(width), height: Math.round(height) };
}

function measureJpeg(b: Uint8Array): { width: number; height: number } {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) {
      i++;
      continue;
    }
    const marker = b[i + 1];
    if (marker === 0xff) {
      i++;
      continue;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    const length = u16be(b, i + 2);
    // SOF0..SOF15 except DHT (C4), JPG (C8) and DAC (CC).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: u16be(b, i + 5), width: u16be(b, i + 7) };
    }
    i += 2 + length;
  }
  return { width: 0, height: 0 };
}

function measureWebp(b: Uint8Array): { width: number; height: number } {
  const kind = String.fromCharCode(b[12], b[13], b[14], b[15]);
  if (kind === "VP8X" && b.length >= 30) return { width: u24le(b, 24) + 1, height: u24le(b, 27) + 1 };
  if (kind === "VP8L" && b.length >= 25) {
    const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (kind === "VP8 " && b.length >= 30) return { width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff };
  return { width: 0, height: 0 };
}

/** Intrinsic size in CSS pixels; zeros when it cannot be determined cheaply. */
export function measureImage(bytes: Uint8Array, mime: string): { width: number; height: number } {
  try {
    switch (mime) {
      case "image/png":
        return bytes.length >= 24 ? { width: u32be(bytes, 16), height: u32be(bytes, 20) } : { width: 0, height: 0 };
      case "image/gif":
        return bytes.length >= 10 ? { width: u16le(bytes, 6), height: u16le(bytes, 8) } : { width: 0, height: 0 };
      case "image/jpeg":
        return measureJpeg(bytes);
      case "image/webp":
        return measureWebp(bytes);
      case "image/bmp":
        return bytes.length >= 26
          ? { width: u32le(bytes, 18) | 0, height: Math.abs(u32le(bytes, 22) | 0) }
          : { width: 0, height: 0 };
      case "image/svg+xml":
        return measureSvg(bytes);
      default:
        return { width: 0, height: 0 };
    }
  } catch {
    return { width: 0, height: 0 };
  }
}

function decodeDataUri(src: string): { bytes: Uint8Array } | null {
  const comma = src.indexOf(",");
  if (comma < 0) return null;
  const meta = src.slice(5, comma);
  const payload = src.slice(comma + 1);
  const parts = meta.split(";");
  try {
    if (parts.some((p) => p.toLowerCase() === "base64")) {
      const binary = atob(payload.replace(/\s+/g, ""));
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return { bytes };
    }
    return { bytes: new TextEncoder().encode(decodeURIComponent(payload)) };
  } catch {
    return null;
  }
}

async function fetchRemote(url: string): Promise<{ bytes: Uint8Array } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REMOTE_TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal, redirect: "follow", credentials: "omit" });
    if (!response.ok) return null;
    const length = Number(response.headers.get("content-length") ?? 0);
    if (length > MAX_REMOTE_BYTES) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > MAX_REMOTE_BYTES) return null;
    return { bytes };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Convert a `file://` URL to a local path (Windows drive letters included). */
function fileUrlToPath(url: string): string {
  let path = url.replace(/^file:\/\//i, "");
  path = path.replace(/^localhost(?=\/)/i, "");
  try {
    path = decodeURIComponent(path);
  } catch {
    /* keep as is */
  }
  return /^\/[A-Za-z]:[\\/]/.test(path) ? path.slice(1) : path;
}

function localPath(src: string, baseDir: string | null): string | null {
  let path: string;
  if (/^file:/i.test(src)) {
    path = fileUrlToPath(src.replace(/[?#].*$/, ""));
  } else {
    path = src.replace(/[?#].*$/, "");
    try {
      path = decodeURIComponent(path);
    } catch {
      /* keep the raw path */
    }
  }
  if (!path) return null;
  if (isAbsolute(path)) return path;
  return baseDir ? resolvePath(baseDir, path) : null;
}

/**
 * Create the `loadImage` function of an export context. Results (including
 * failures) are cached for the lifetime of the returned function. It never throws.
 */
export function createImageLoader(baseDir: string | null): (src: string) => Promise<LoadedImage | null> {
  const cache = new Map<string, Promise<LoadedImage | null>>();

  async function load(src: string): Promise<LoadedImage | null> {
    let raw: { bytes: Uint8Array } | null = null;
    if (/^data:/i.test(src)) {
      raw = decodeDataUri(src);
    } else if (/^https?:\/\//i.test(src)) {
      raw = await fetchRemote(src);
    } else if (/^[a-z][a-z0-9+.-]+:/i.test(src) && !/^file:/i.test(src) && !/^[A-Za-z]:[\\/]/.test(src)) {
      return null; // unknown scheme (ftp:, blob:, javascript:...)
    } else {
      const path = localPath(src, baseDir);
      if (!path) return null;
      try {
        raw = { bytes: await platform().readBinaryFile(path) };
      } catch {
        return null;
      }
    }
    if (!raw || raw.bytes.length === 0) return null;
    // Only the content is trusted: a wrong extension or Content-Type must not produce a broken image.
    const mime = sniffMime(raw.bytes);
    if (!mime) return null;
    return { bytes: raw.bytes, mime, ...measureImage(raw.bytes, mime) };
  }

  return (src: string) => {
    const key = src.trim();
    let hit = cache.get(key);
    if (!hit) {
      hit = load(key).catch(() => null);
      cache.set(key, hit);
    }
    return hit;
  };
}

/** Standard base64 of a byte array (chunked so that large images do not overflow the call stack). */
export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

export function toDataUri(image: LoadedImage): string {
  return `data:${image.mime};base64,${toBase64(image.bytes)}`;
}
