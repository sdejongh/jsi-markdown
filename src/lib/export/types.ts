/**
 * Internal contract of the export module, shared by the individual exporters.
 * CONTRACT - keep these names and signatures.
 */
import type { ExportOptions } from "./index";

export interface LoadedImage {
  bytes: Uint8Array;
  /** e.g. "image/png", "image/jpeg", "image/svg+xml", "image/gif", "image/webp". */
  mime: string;
  /** Intrinsic size in CSS pixels (0 when unknown). */
  width: number;
  height: number;
}

/** Everything an exporter needs, resolved once by the export orchestrator. */
export interface ExportContext {
  /** Markdown source ("\n" line endings). */
  markdown: string;
  /** Resolved document title (option, front matter, first heading, or file name). */
  title: string;
  /** From the front matter, when present. */
  author: string | null;
  /** From the front matter, as written (not reformatted). */
  date: string | null;
  /** BCP 47 language tag from the front matter (`lang`), else the UI locale. */
  lang: string;
  frontMatter: Record<string, unknown> | null;
  /** Directory used to resolve relative image paths, or null for unsaved documents. */
  baseDir: string | null;
  /** Render theme id to use (see `$lib/themes`). */
  themeId: string;
  /** Colour scheme the theme is rendered in. */
  scheme: "light" | "dark";
  options: ExportOptions;
  /**
   * Load an image referenced by the document (relative or absolute local path,
   * `data:` URI, or http(s) URL). Resolves to null when it cannot be loaded;
   * exporters must then degrade gracefully (alt text), never fail the export.
   */
  loadImage(src: string): Promise<LoadedImage | null>;
}

/** An exporter producing the bytes of the output file. */
export type BinaryExporter = (context: ExportContext) => Promise<Uint8Array>;
