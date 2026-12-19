/**
 * Self-contained HTML document builder, shared by the HTML and PDF exporters.
 *
 * Math decision: KaTeX HTML output with only the fonts the formulas use embedded as
 * base64 woff2 (typically 25-80 kB for a document with a few formulas, 260 kB at most).
 * MathML-only output would be smaller, but its rendering differs between browsers
 * and print engines (spacing, fonts, stretchy delimiters), while KaTeX HTML looks
 * the same everywhere and matches the preview. The HTML export also keeps the
 * MathML copy KaTeX emits, which gives screen readers and copy/paste the formula.
 */
import { settings } from "../core/settings.svelte";
import { dirname, isAbsolute, resolvePath } from "../core/paths";
import { platform } from "../platform";
import { getBaseCss, renderDocument } from "../markdown";
import { scopeCss } from "../markdown/scope-css";
import { loadThemeCss, themeBackground } from "../themes";
import { embeddedFontCss, usedFontFaces } from "./fonts";
import { toDataUri } from "./images";
import type { ExportContext } from "./types";

export interface HtmlBuildOptions {
  /** Inline local and remote images as data URIs. */
  embedImages: boolean;
  /** Absolute path of the output file, used to relativise local image paths when not embedding. */
  outputPath: string | null;
  /** `print` drops the MathML copy of formulas, removes failed images and adds `printCss`. */
  target: "html" | "pdf";
  /** Extra CSS appended after the theme and the custom CSS (used by the PDF exporter). */
  extraCss?: string;
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Make CSS text safe to place in a `<style>` element. */
export function safeCss(css: string): string {
  return css.replace(/<\/(style)/gi, "<\\/$1").replace(/<!--/g, "<\\!--");
}

const SCHEME_URL = /^[a-z][a-z0-9+.-]+:/i;

function encodePath(path: string): string {
  return path
    .split("/")
    .map((segment) => encodeURIComponent(segment).replace(/%40/g, "@"))
    .join("/");
}

/** Relative URL from the directory `fromDir` to `target` (both absolute), or null across drives/roots. */
export function relativeUrl(fromDir: string, target: string): string | null {
  const split = (p: string) => p.replace(/\\/g, "/").split("/").filter(Boolean);
  const from = split(fromDir);
  const to = split(target);
  if (/^[A-Za-z]:$/.test(from[0] ?? "") && (from[0] ?? "").toLowerCase() !== (to[0] ?? "").toLowerCase()) return null;
  let common = 0;
  while (common < from.length && common < to.length - 1 && from[common] === to[common]) common++;
  const up = from.length - common;
  const rest = to.slice(common);
  return encodePath([...Array<string>(up).fill(".."), ...rest].join("/"));
}

function decodedPath(src: string): string {
  const path = src.replace(/[?#].*$/, "");
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

/** Absolute local path of an image `src`, or null when it is not a local file reference. */
function localImagePath(src: string, baseDir: string | null): string | null {
  if (/^file:/i.test(src)) {
    let path = decodedPath(src.replace(/^file:\/\//i, ""));
    if (/^\/[A-Za-z]:[\\/]/.test(path)) path = path.slice(1);
    return path;
  }
  if (SCHEME_URL.test(src) && !/^[A-Za-z]:[\\/]/.test(src)) return null;
  if (src.startsWith("//") || src.startsWith("#")) return null;
  const path = decodedPath(src);
  if (isAbsolute(path)) return path;
  return baseDir ? resolvePath(baseDir, path) : null;
}

/** Inline or relativise the images of a rendered document. */
export async function processImages(
  root: HTMLElement,
  context: ExportContext,
  options: Pick<HtmlBuildOptions, "embedImages" | "outputPath" | "target">,
): Promise<void> {
  const images = Array.from(root.querySelectorAll<HTMLImageElement>("img[src]"));
  await Promise.all(
    images.map(async (img) => {
      const src = (img.getAttribute("src") ?? "").trim();
      if (!src || src.startsWith("#")) return;
      img.removeAttribute("srcset");
      if (options.embedImages) {
        const loaded = await context.loadImage(src);
        if (loaded) {
          img.setAttribute("src", toDataUri(loaded));
          return;
        }
        if (options.target === "pdf" || /^file:/i.test(src) || localImagePath(src, context.baseDir)) {
          // Printed from a temporary location, or a local file we could not read: keep the alt text.
          const note = root.ownerDocument.createElement("span");
          note.className = "image-missing";
          note.textContent = img.getAttribute("alt") || "";
          img.replaceWith(note);
        }
        return; // remote images that failed to load keep their address (they work when online)
      }
      const local = localImagePath(src, context.baseDir);
      if (local && options.outputPath) {
        const relative = relativeUrl(dirname(options.outputPath), local);
        img.setAttribute("src", relative ?? platform().fileUrl(local));
      } else if (local) {
        img.setAttribute("src", platform().fileUrl(local));
      }
    }),
  );
}

function markCheckboxes(root: HTMLElement): void {
  for (const box of root.querySelectorAll<HTMLInputElement>("input[type=checkbox]")) {
    box.disabled = true;
    box.setAttribute("disabled", "");
  }
}

async function generatorName(): Promise<string> {
  try {
    const info = await platform().appInfo();
    return `JSI Markdown ${info.version}`;
  } catch {
    return "JSI Markdown";
  }
}

/** Build the complete self-contained HTML document of a context. */
export async function buildHtml(context: ExportContext, options: HtmlBuildOptions): Promise<string> {
  const print = options.target === "pdf";
  const rendered = await renderDocument(context.markdown, {
    theme: context.scheme,
    mathOutput: print ? "html" : "htmlAndMathml",
    sourceMap: false,
    resolveUrl: null,
  });
  try {
    markCheckboxes(rendered.element);
    await processImages(rendered.element, context, options);
    const body = rendered.element.innerHTML;

    const faces = usedFontFaces(body);
    const [baseCss, themeCss, fontCss, generator] = await Promise.all([
      getBaseCss({ fontBaseUrl: null }),
      loadThemeCss(context.themeId),
      embeddedFontCss(faces),
      generatorName(),
    ]);
    const background = themeBackground(context.themeId, context.scheme);
    const customCss = scopeCss(settings.value.preview.customCss ?? "", "body");
    const css = [
      fontCss,
      baseCss,
      themeCss,
      `html{background:${background}}body{margin:0;background:${background}}`,
      customCss,
      options.extraCss ?? "",
    ]
      .filter(Boolean)
      .join("\n");

    const meta = [
      `<meta charset="utf-8">`,
      `<meta name="viewport" content="width=device-width, initial-scale=1">`,
      `<meta name="color-scheme" content="${context.scheme}">`,
      `<meta name="generator" content="${escapeHtml(generator)}">`,
      context.author ? `<meta name="author" content="${escapeHtml(context.author)}">` : "",
      context.date ? `<meta name="date" content="${escapeHtml(context.date)}">` : "",
    ]
      .filter(Boolean)
      .join("\n");

    return `<!doctype html>
<html lang="${escapeHtml(context.lang)}">
<head>
${meta}
<title>${escapeHtml(context.title)}</title>
<style>
${safeCss(css)}
</style>
</head>
<body>
<article class="markdown-body" data-scheme="${context.scheme}">
${body}
</article>
</body>
</html>
`;
  } finally {
    rendered.dispose();
  }
}
