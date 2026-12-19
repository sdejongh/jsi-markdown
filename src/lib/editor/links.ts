/** Resolving images/links relative to the active document, and pasted file paths. */
import { EditorSelection } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { documents } from "../core/documents.svelte";
import { basename, dirname, isAbsolute, isMarkdownPath, resolvePath, stripExt } from "../core/paths";
import { platform } from "../platform";

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const IMAGE_EXT = /\.(png|jpe?g|gif|svg|webp|avif|bmp|ico|tiff?)$/i;

function decode(path: string): string {
  try {
    return decodeURI(path);
  } catch {
    return path;
  }
}

function activeDir(): string | null {
  const path = documents.active?.path;
  return path ? dirname(path) : null;
}

/** Image `src` found in the document -> displayable URL. */
export function resolveImageUrl(src: string): string {
  const trimmed = src.trim();
  if (!trimmed || trimmed.startsWith("#") || (SCHEME.test(trimmed) && !/^[A-Za-z]:[\\/]/.test(trimmed))) return trimmed;
  const path = decode(trimmed.replace(/[?#].*$/, ""));
  if (isAbsolute(path)) return platform().fileUrl(path);
  const dir = activeDir();
  return dir ? platform().fileUrl(resolvePath(dir, path)) : trimmed;
}

/** Follow a link: web/mail links open externally, relative Markdown files open in a tab. */
export function openLink(href: string, onAnchor?: (anchor: string) => void): void {
  const target = href.trim();
  if (!target) return;
  if (/^(https?:|mailto:)/i.test(target)) {
    void platform().openExternal(target);
    return;
  }
  if (target.startsWith("#")) {
    onAnchor?.(decode(target.slice(1)));
    return;
  }
  if (SCHEME.test(target) && !/^[A-Za-z]:[\\/]/.test(target)) return; // other schemes are not followed
  const path = decode(target.replace(/[?#].*$/, ""));
  if (!isMarkdownPath(path)) return; // never launch arbitrary local files from a document
  const dir = activeDir();
  const resolved = isAbsolute(path) ? path : dir ? resolvePath(dir, path) : null;
  if (resolved) void documents.open(resolved);
}

/** GitHub-like heading slug, used to follow `#anchor` links. */
export function slugify(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
}

// --- Relative paths ----------------------------------------------------------

function splitPath(path: string): string[] {
  return path.split(/[\\/]+/).filter(Boolean);
}

/** Path of `target` relative to directory `fromDir`, with `/` separators. */
export function relativePath(fromDir: string, target: string): string {
  const from = splitPath(fromDir);
  const to = splitPath(target);
  // Different Windows drives: no relative path exists.
  if (/^[A-Za-z]:/.test(from[0] ?? "") && from[0]?.toLowerCase() !== to[0]?.toLowerCase()) return target.replace(/\\/g, "/");
  let i = 0;
  const caseless = /^[A-Za-z]:/.test(from[0] ?? "");
  while (i < from.length && i < to.length && (caseless ? from[i].toLowerCase() === to[i].toLowerCase() : from[i] === to[i])) i++;
  const up = from.slice(i).map(() => "..");
  return [...up, ...to.slice(i)].join("/") || ".";
}

function encodeLinkPath(path: string): string {
  return /[\s()<>]/.test(path) ? encodeURI(path).replace(/\(/g, "%28").replace(/\)/g, "%29") : path;
}

/** Link destination for a local file: relative to the document when it is saved. */
export function hrefForFile(path: string, docPath: string | null): string {
  return encodeLinkPath(docPath ? relativePath(dirname(docPath), path) : path.replace(/\\/g, "/"));
}

/** Markdown for a local file: an image embed for images, a link otherwise. */
export function markdownForFile(path: string, docPath: string | null): string {
  const name = basename(path);
  const href = hrefForFile(path, docPath);
  return IMAGE_EXT.test(name) ? `![${stripExt(name)}](${href})` : `[${name}](${href})`;
}

/** Paths from pasted/dropped text: `file://` URIs or absolute paths, one per line. */
export function pathsFromText(text: string): string[] | null {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith("#"));
  if (!lines.length || lines.length > 50) return null;
  const paths: string[] = [];
  for (const line of lines) {
    if (/^file:\/\//i.test(line)) {
      try {
        const url = new URL(line);
        let path = decodeURIComponent(url.pathname);
        if (/^\/[A-Za-z]:\//.test(path)) path = path.slice(1).replace(/\//g, "\\");
        paths.push(path);
      } catch {
        return null;
      }
    } else if (isAbsolute(line) && !/\s{2,}/.test(line)) paths.push(line);
    else return null;
  }
  return paths;
}

function insertFiles(view: EditorView, paths: string[]): void {
  const docPath = documents.active?.path ?? null;
  const text = paths.map((path) => markdownForFile(path, docPath)).join("\n");
  const { from, to } = view.state.selection.main;
  view.dispatch({
    changes: { from, to, insert: text },
    selection: EditorSelection.cursor(from + text.length),
    scrollIntoView: true,
    userEvent: "input.paste",
  });
}

/**
 * Paste of image file paths / file URIs inserts Markdown image or link syntax
 * (relative to the document when it is saved). Files dropped from the operating
 * system are handled by `image-drop.ts`.
 */
export const filePaste = EditorView.domEventHandlers({
  paste(event, view) {
    const text = event.clipboardData?.getData("text/plain") ?? "";
    const paths = text ? pathsFromText(text) : null;
    if (!paths || !paths.some((path) => IMAGE_EXT.test(path))) return false;
    event.preventDefault();
    insertFiles(view, paths);
    return true;
  },
});
