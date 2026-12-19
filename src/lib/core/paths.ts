/** Minimal path helpers that work with both POSIX and Windows separators. */

const SEP = /[\\/]/;

export function basename(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  const parts = trimmed.split(SEP);
  return parts[parts.length - 1] ?? "";
}

export function dirname(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  const idx = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  if (idx < 0) return "";
  if (idx === 0) return trimmed[0];
  return trimmed.slice(0, idx);
}

export function extname(path: string): string {
  const name = basename(path);
  const idx = name.lastIndexOf(".");
  return idx <= 0 ? "" : name.slice(idx).toLowerCase();
}

export function stripExt(name: string): string {
  const idx = name.lastIndexOf(".");
  return idx <= 0 ? name : name.slice(0, idx);
}

export function joinPath(dir: string, name: string): string {
  if (!dir) return name;
  const sep = dir.includes("\\") && !dir.includes("/") ? "\\" : "/";
  return dir.replace(/[\\/]+$/, "") + sep + name;
}

export function isAbsolute(path: string): boolean {
  return /^([\\/]|[A-Za-z]:[\\/])/.test(path);
}

/** Resolve `relative` against `baseDir`, normalising `.` and `..` segments. */
export function resolvePath(baseDir: string, relative: string): string {
  if (isAbsolute(relative)) return relative;
  const sep = baseDir.includes("\\") && !baseDir.includes("/") ? "\\" : "/";
  const parts = baseDir.split(SEP);
  for (const seg of relative.split(SEP)) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") {
      if (parts.length > 1) parts.pop();
    } else parts.push(seg);
  }
  return parts.join(sep);
}

export const MARKDOWN_EXTENSIONS = [".md", ".markdown", ".mdown", ".mkd", ".mdx", ".txt"];

export function isMarkdownPath(path: string): boolean {
  return MARKDOWN_EXTENSIONS.includes(extname(path));
}

/** Is `path` located in `dir` or one of its sub-folders? */
export function isInsideDir(dir: string, path: string): boolean {
  const segments = (value: string) => value.split(/[\\/]+/).filter(Boolean);
  const base = segments(dir);
  const target = segments(path);
  if (target.length <= base.length) return false;
  const caseless = /^[A-Za-z]:/.test(base[0] ?? "");
  return base.every((part, i) => (caseless ? part.toLowerCase() === target[i].toLowerCase() : part === target[i]));
}
