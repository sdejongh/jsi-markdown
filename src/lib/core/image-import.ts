/**
 * Images dropped on a document: link them where they are, or copy them into an
 * assets folder next to the document (`settings.editor.imageDrop`).
 */
import { t } from "../i18n/index.svelte";
import { platform } from "../platform";
import { ask, notify } from "./dialogs";
import { basename, dirname, extname, joinPath, stripExt } from "./paths";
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

function segments(path: string): string[] {
  return path.split(/[\\/]+/).filter(Boolean);
}

/** Is `path` located in `dir` or one of its sub-folders? */
export function isInsideDir(dir: string, path: string): boolean {
  const base = segments(dir);
  const target = segments(path);
  if (target.length <= base.length) return false;
  const caseless = /^[A-Za-z]:/.test(base[0] ?? "");
  return base.every((part, i) => (caseless ? part.toLowerCase() === target[i].toLowerCase() : part === target[i]));
}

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
 * Copy `source` into `<document folder>/<folder>` and return the path of the copy.
 * An existing file is never overwritten: an identical one is reused, a different
 * one makes the copy take a numbered name.
 */
export async function copyImageNextTo(docPath: string, source: string, folder: string): Promise<string> {
  const host = platform();
  const dir = joinPath(dirname(docPath), sanitizeImageFolder(folder));
  if (!(await host.stat(dir)).exists) await host.createDir(dir);
  const bytes = await host.readBinaryFile(source);
  const taken = new Set((await host.readDir(dir)).map((entry) => entry.name.toLowerCase()));
  let name = basename(source);
  if (taken.has(name.toLowerCase())) {
    const existing = await host.readBinaryFile(joinPath(dir, name)).catch(() => null);
    if (existing && sameBytes(existing, bytes)) return joinPath(dir, name);
    name = uniqueFileName(name, taken);
  }
  const target = joinPath(dir, name);
  await host.writeBinaryFile(target, bytes);
  return target;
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
