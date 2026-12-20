/**
 * Images dropped on a document: link them where they are, or copy them into an
 * assets folder next to the document (`settings.editor.imageDrop`).
 */
import { t } from "../i18n/index.svelte";
import { platform } from "../platform";
import { ask, notify } from "./dialogs";
import { documents } from "./documents.svelte";
import { basename, dirname, extname, isAbsolute, isInsideDir, joinPath, resolvePath, stripExt } from "./paths";
import { settings } from "./settings.svelte";
import { workspace } from "./workspace.svelte";

const IMAGE_EXT = /\.(png|jpe?g|gif|svg|webp|avif|bmp|ico|tiff?)$/i;
export const DEFAULT_IMAGE_FOLDER = "assets";

export function isImagePath(path: string): boolean {
  return IMAGE_EXT.test(path);
}

/** A relative folder below the document's folder: no absolute path, no `..`. */
export function sanitizeImageFolder(name: string): string {
  const parts = name
    .split(/[\\/]+/)
    .map((part) => part.trim())
    .filter((part) => part && part !== "." && part !== ".." && !part.includes(":"));
  return parts.join("/") || DEFAULT_IMAGE_FOLDER;
}

export { isInsideDir };

/** `photo.png` -> `photo-2.png`, `photo-3.png`... until the name is free (case-insensitive). */
export function uniqueFileName(name: string, taken: ReadonlySet<string>): string {
  if (!taken.has(name.toLowerCase())) return name;
  const ext = extname(name);
  const stem = stripExt(name);
  for (let n = 2; ; n++) {
    const candidate = `${stem}-${n}${ext}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * Write `bytes` as `name` into `<document folder>/<folder>` and return the path written.
 * An existing file is never overwritten: an identical one is reused, a different
 * one makes the new file take a numbered name.
 */
async function storeNextTo(docPath: string, name: string, bytes: Uint8Array, folder: string): Promise<string> {
  const host = platform();
  const dir = joinPath(dirname(docPath), sanitizeImageFolder(folder));
  if (!(await host.stat(dir)).exists) await host.createDir(dir);
  const taken = new Set((await host.readDir(dir)).map((entry) => entry.name.toLowerCase()));
  if (taken.has(name.toLowerCase())) {
    const existing = await host.readBinaryFile(joinPath(dir, name)).catch(() => null);
    if (existing && sameBytes(existing, bytes)) return joinPath(dir, name);
    name = uniqueFileName(name, taken);
  }
  const target = joinPath(dir, name);
  await host.writeBinaryFile(target, bytes);
  return target;
}

/** Copy the file `source` into `<document folder>/<folder>` and return the path of the copy. */
export async function copyImageNextTo(docPath: string, source: string, folder: string): Promise<string> {
  return storeNextTo(docPath, basename(source), await platform().readBinaryFile(source), folder);
}

// --- Link destinations ----------------------------------------------------------

/** Where the destination of a Markdown link or image points. */
export type LinkTarget = { kind: "remote"; url: string } | { kind: "local"; path: string; inside: boolean };

/**
 * Resolve a link destination against the document. `inside` tells whether a local
 * file sits below the document's folder. Anchors, mail links, data URIs and other
 * schemes resolve to null.
 */
export function resolveLinkTarget(href: string, docPath: string | null): LinkTarget | null {
  const raw = href.trim();
  if (!raw || raw.startsWith("#")) return null;
  if (/^https?:\/\//i.test(raw)) return { kind: "remote", url: raw };
  let path: string;
  if (/^file:\/\//i.test(raw)) {
    try {
      path = decodeURIComponent(new URL(raw).pathname);
    } catch {
      return null;
    }
    if (/^\/[A-Za-z]:\//.test(path)) path = path.slice(1);
  } else if (/^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^[A-Za-z]:[\\/]/.test(raw)) {
    return null;
  } else {
    path = raw.replace(/[?#].*$/, "");
    try {
      path = decodeURI(path);
    } catch {
      /* keep the raw path */
    }
  }
  const docDir = docPath ? dirname(docPath) : null;
  const absolute = isAbsolute(path) ? path : docDir ? resolvePath(docDir, path) : null;
  if (!absolute) return null;
  return { kind: "local", path: absolute, inside: docDir !== null && isInsideDir(docDir, absolute) };
}

const MAX_DOWNLOAD_BYTES = 50 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 30_000;
const IMAGE_TYPES: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/gif": ".gif",
  "image/svg+xml": ".svg",
  "image/webp": ".webp",
  "image/avif": ".avif",
  "image/bmp": ".bmp",
  "image/x-icon": ".ico",
  "image/vnd.microsoft.icon": ".ico",
  "image/tiff": ".tiff",
};

/**
 * File name for a downloaded image: the last segment of the URL, with an extension
 * taken from the content type when the URL has none. Null when nothing says the
 * resource is an image.
 */
export function fileNameForDownload(url: string, contentType: string | null): string | null {
  let name = "";
  try {
    name = decodeURIComponent(basename(new URL(url).pathname));
  } catch {
    /* no usable name in the URL */
  }
  // The name comes from a remote document: keep it a plain file name.
  name = name
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")
    .replace(/^\.+/, "")
    .slice(-120);
  const extension = IMAGE_TYPES[(contentType ?? "").split(";")[0].trim().toLowerCase()];
  if (isImagePath(name)) return name;
  return extension ? `${stripExt(name) || "image"}${extension}` : null;
}

/** Download a remote image into `<document folder>/<folder>` and return the path written. */
export async function downloadImageNextTo(docPath: string, url: string, folder: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);
  try {
    // The webview refuses the answer of servers that do not allow cross-origin reads.
    const response = await fetch(url, { signal: controller.signal, redirect: "follow", credentials: "omit" }).catch(() => {
      throw new Error(t("core.imageDrop.downloadFailed"));
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const name = fileNameForDownload(url, response.headers.get("content-type"));
    if (!name) throw new Error(t("core.imageDrop.notAnImage"));
    if (Number(response.headers.get("content-length") ?? 0) > MAX_DOWNLOAD_BYTES) throw new Error(t("core.imageDrop.tooLarge"));
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > MAX_DOWNLOAD_BYTES) throw new Error(t("core.imageDrop.tooLarge"));
    return await storeNextTo(docPath, name, bytes, folder);
  } finally {
    clearTimeout(timer);
  }
}

/** Bring the file behind a link next to the document; returns the path of the local copy. */
export async function copyLinkTargetNextTo(docPath: string, target: LinkTarget, folder: string): Promise<string> {
  const copy =
    target.kind === "remote"
      ? await downloadImageNextTo(docPath, target.url, folder)
      : await copyImageNextTo(docPath, target.path, folder);
  const docDir = dirname(docPath);
  if (workspace.root) void workspace.refresh(docDir).then(() => workspace.refresh(joinPath(docDir, sanitizeImageFolder(folder))));
  return copy;
}

/**
 * Decide where dropped images live and return the paths to reference, in the same
 * order as `paths`. Resolves to null when the user cancels.
 *
 * Nothing is asked or copied for an unsaved document (there is no folder to copy
 * into) or for images already located below the document's folder.
 */
export async function importDroppedImages(paths: string[], docPath: string | null): Promise<string[] | null> {
  const editor = settings.value.editor;
  if (!docPath) {
    if (editor.imageDrop !== "link") notify("info", t("core.imageDrop.unsaved"));
    return paths;
  }
  const docDir = dirname(docPath);
  const outside = paths.filter((path) => !isInsideDir(docDir, path));
  if (outside.length === 0) return paths;

  const folder = sanitizeImageFolder(editor.imageFolder);
  let mode: string | null = editor.imageDrop;
  if (mode === "ask") {
    let remember = false;
    mode = await ask({
      title: t("core.imageDrop.title"),
      message:
        outside.length === 1
          ? t("core.imageDrop.messageOne", { name: basename(outside[0]) })
          : t("core.imageDrop.messageMany", { count: outside.length }),
      detail: t("core.imageDrop.detail", { folder }),
      buttons: [
        { id: "copy", label: t("core.imageDrop.copy", { folder }), kind: "primary" },
        { id: "link", label: t("core.imageDrop.link") },
        { id: "cancel", label: t("core.dialog.cancel") },
      ],
      cancelId: "cancel",
      checkbox: { label: t("core.imageDrop.remember"), onchange: (checked) => (remember = checked) },
    });
    if (mode !== "copy" && mode !== "link") return null;
    if (remember) settings.value.editor.imageDrop = mode;
  }
  if (mode !== "copy") return paths;

  const result: string[] = [];
  for (const path of paths) {
    if (!outside.includes(path)) {
      result.push(path);
      continue;
    }
    try {
      result.push(await copyImageNextTo(docPath, path, folder));
    } catch (error) {
      // Keep the image usable: link the original when the copy fails.
      notify("error", t("core.imageDrop.copyFailed", { name: basename(path) }), error instanceof Error ? error.message : String(error));
      result.push(path);
    }
  }
  // Show the new files at once, without waiting for the folder watcher.
  if (workspace.root) void workspace.refresh(docDir).then(() => workspace.refresh(joinPath(docDir, folder)));
  return result;
}

// --- Pasted images --------------------------------------------------------------

const GENERIC_NAME = /^image(\.\w+)?$/i;

/** File extension for an image MIME type the app can store, or null for any other type. */
function extensionForType(type: string): string | null {
  const mime = type.split(";")[0].trim().toLowerCase();
  return Object.hasOwn(IMAGE_TYPES, mime) ? IMAGE_TYPES[mime] : null;
}

/** Whether a clipboard file of this MIME type can be pasted as an image. */
export function isPasteableImageType(type: string): boolean {
  return extensionForType(type) !== null;
}

/**
 * File name for an image pasted from the clipboard. A missing or generic name (what
 * browsers give screenshots) becomes `image-YYYYMMDD-HHMMSS<ext>` in local time; a
 * real name is kept, reduced to a plain file name, with the extension of the type.
 * Null when the type is not a supported image type.
 */
export function fileNameForPaste(file: { name: string; type: string }, now: Date): string | null {
  const extension = extensionForType(file.type);
  if (!extension) return null;
  let name = file.name
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")
    .replace(/^\.+/, "")
    .trim()
    .slice(-120);
  if (!name || GENERIC_NAME.test(name)) {
    const pad = (n: number) => String(n).padStart(2, "0");
    const date = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
    const time = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    return `image-${date}-${time}${extension}`;
  }
  const own = extname(name).toLowerCase();
  const accepted = own === extension || (extension === ".jpg" && own === ".jpeg") || (extension === ".tiff" && own === ".tif");
  return accepted ? name : `${stripExt(name) || "image"}${extension}`;
}

/**
 * Save images pasted from the clipboard next to the document `docId` and return the
 * absolute paths written, in order. Null when nothing should be inserted: the user
 * declined to save an unsaved document, or no image could be stored.
 */
export async function importPastedImages(files: File[], docId: string): Promise<string[] | null> {
  let doc = documents.byId(docId);
  if (!doc) return null;
  if (!doc.path) {
    const folder = sanitizeImageFolder(settings.value.editor.imageFolder);
    const choice = await ask({
      title: t("core.imagePaste.unsaved.title"),
      message: t("core.imagePaste.unsaved.message"),
      detail: t("core.imagePaste.unsaved.detail", { folder }),
      buttons: [
        { id: "save", label: t("core.imagePaste.unsaved.save"), kind: "primary" },
        { id: "cancel", label: t("core.dialog.cancel") },
      ],
      cancelId: "cancel",
    });
    if (choice !== "save") return null;
    if (!(await documents.saveAs(docId))) return null;
    doc = documents.byId(docId);
    if (!doc?.path) return null;
  }
  const docPath = doc.path;
  if (!docPath) return null;
  const folder = sanitizeImageFolder(settings.value.editor.imageFolder);
  const stored: string[] = [];
  const now = new Date();
  for (const file of files) {
    const name = fileNameForPaste(file, now);
    if (!name) continue;
    if (file.size > MAX_DOWNLOAD_BYTES) {
      notify("error", t("core.imagePaste.failed"), t("core.imageDrop.tooLarge"));
      continue;
    }
    try {
      stored.push(await storeNextTo(docPath, name, new Uint8Array(await file.arrayBuffer()), folder));
    } catch (error) {
      notify("error", t("core.imagePaste.failed"), error instanceof Error ? error.message : String(error));
    }
  }
  if (stored.length === 0) return null;
  const docDir = dirname(docPath);
  if (workspace.root) void workspace.refresh(docDir).then(() => workspace.refresh(joinPath(docDir, folder)));
  return stored;
}
