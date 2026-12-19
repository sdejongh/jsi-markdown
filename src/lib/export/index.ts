/**
 * Document export. CONTRACT - keep these exports and signatures.
 *
 * Native formats: html, pdf, docx, odt, epub. Other formats are offered as
 * `pandoc:<writer>` when a local Pandoc is detected.
 */
import type { Command } from "../core/commands.svelte";
import { registerCommands } from "../core/commands.svelte";
import type { ExportFormat, PdfOptions } from "../core/types";

export interface ExportFormatInfo {
  id: ExportFormat;
  /** Display name, e.g. "PDF", "Word (DOCX)". */
  label: string;
  /** File extension without dot. */
  extension: string;
  kind: "native" | "pandoc";
}

export interface ExportOptions {
  /** Render theme id. Default: `settings.value.export.theme ?? settings.value.preview.theme`. */
  theme?: string;
  /** Document title. Default: front matter title, first heading, or the file name. */
  title?: string;
  /** PDF page setup. Default: `settings.value.export.pdf`. */
  pdf?: Partial<PdfOptions>;
  /** Inline images as data URIs (HTML). Default: `settings.value.export.embedImages`. */
  embedImages?: boolean;
}

export interface ExportSource {
  markdown: string;
  /** Directory used to resolve relative image paths, or null. */
  baseDir: string | null;
  /** Fallback title (usually the file name without extension). */
  name: string;
}

/** Formats available on this machine (native ones, plus Pandoc writers when installed). */
export async function listExportFormats(): Promise<ExportFormatInfo[]> {
  return [];
}

/** Export Markdown source to `outputPath`. Rejects with a readable message on failure. */
export async function exportMarkdown(
  _source: ExportSource,
  _format: ExportFormat,
  _outputPath: string,
  _options?: ExportOptions,
): Promise<void> {
  throw new Error("not implemented");
}

/** Export an open document (by id) to `outputPath`. */
export async function exportDocument(
  _docId: string,
  _format: ExportFormat,
  _outputPath: string,
  _options?: ExportOptions,
): Promise<void> {
  throw new Error("not implemented");
}

/**
 * Ask for a destination with the native save dialog, export the active
 * document, and report the outcome with a toast. Resolves to the output path,
 * or null when cancelled.
 */
export async function exportActiveWithDialog(_format: ExportFormat, _options?: ExportOptions): Promise<string | null> {
  return null;
}

/** Registers `export.html`, `export.pdf`, `export.docx`, `export.odt`, `export.epub`. */
export function registerExportCommands(): () => void {
  const commands: Command[] = [];
  return registerCommands(commands);
}
