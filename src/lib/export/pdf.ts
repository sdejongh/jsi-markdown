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
 * Print-specific CSS. Isolated here so the rules agreed with the native
 * backend are trivial to adjust. The native side owns the page size, orientation
 * and margins: no `@page` size or margin is set here.
 */
export function printCss(context: ExportContext): string {
  const background = themeBackground(context.themeId, context.scheme);
  return [
    `html,body{-webkit-print-color-adjust:exact;print-color-adjust:exact;background:${background}}`,
    `.markdown-body{-webkit-print-color-adjust:exact;print-color-adjust:exact}`,
  ].join("\n");
}

export function resolvePdfOptions(context: ExportContext): PdfOptions {
  return { ...settings.value.export.pdf, ...context.options.pdf };
}

export async function exportPdf(context: ExportContext, outputPath: string): Promise<void> {
  const html = await buildHtml(context, { embedImages: true, outputPath, target: "pdf", extraCss: printCss(context) });
  await platform().printToPdf(html, outputPath, resolvePdfOptions(context));
}
