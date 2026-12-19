/**
 * PDF export: the same self-contained HTML as the HTML export, plus print CSS,
 * handed to the native print-to-PDF backend (`platform().printToPdf`).
 */
import { settings } from "../core/settings.svelte";
import type { PdfOptions } from "../core/types";
import { platform } from "../platform";
import { buildHtml } from "./html";
import { themeBackground } from "../themes";
import type { ExportContext } from "./types";

/**
 * Print-specific CSS, following the contract documented in `src-tauri/src/pdf/mod.rs`:
 * the native side owns the page size, orientation, margins and `print-color-adjust`,
 * so there is no `@page` rule and no colour-adjust rule here. Content wider than the
 * printable width would be clipped, hence the width constraints.
 */
export function printCss(context: ExportContext): string {
  const background = themeBackground(context.themeId, context.scheme);
  return [
    `html,body{margin:0;padding:0;background:${background}}`,
    // Dark pages keep white paper margins (owned by the print settings): inset the text so it
    // does not touch the edge of the dark area.
    `.markdown-body{max-width:none;margin:0;padding:${context.scheme === "dark" ? "0 6mm" : "0"}}`,
    `.markdown-body :is(img,svg,video){max-width:100%;height:auto}`,
    // `break-word`, not `anywhere`: the latter shrinks table columns until words split letter by letter.
    `.markdown-body :is(td,th,a,code){overflow-wrap:break-word}`,
    `.markdown-body .katex-display{overflow:visible;break-inside:avoid}`,
  ].join("\n");
}

export function resolvePdfOptions(context: ExportContext): PdfOptions {
  return { ...settings.value.export.pdf, ...context.options.pdf };
}

export async function exportPdf(context: ExportContext, outputPath: string): Promise<void> {
  const html = await buildHtml(context, { embedImages: true, outputPath, target: "pdf", extraCss: printCss(context) });
  await platform().printToPdf(html, outputPath, resolvePdfOptions(context));
}
