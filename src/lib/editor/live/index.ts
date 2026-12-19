/**
 * Live preview ("WYSIWYG-like") extension for CodeMirror 6. CONTRACT.
 *
 * Returns an extension that renders Markdown in place: syntax markers are
 * hidden and the content is styled/replaced by widgets, except around the
 * cursor/selection where the raw source is shown so it stays editable.
 * The document text is never modified by the extension itself.
 */
import type { Extension } from "@codemirror/state";
import type { MarkdownExtension } from "@lezer/markdown";
import { parserExtensions } from "./parser";
import { liveOptions, resolveOptions, revealField } from "./state";
import { blockField, enterBlocksOnVerticalMotion } from "./blocks";
import { viewExtensions } from "./plugin";
import { livePreviewTheme } from "./theme";

export interface LivePreviewOptions {
  /** Resolve an image `src` found in the document to a displayable URL. */
  resolveImageUrl?: (src: string) => string;
  /** Called when the user follows a link (Ctrl/Cmd+click). */
  openLink?: (href: string) => void;
  /** Render inline/block math with KaTeX. Default true. */
  math?: boolean;
  /** Render ```mermaid blocks as diagrams. Default true. */
  mermaid?: boolean;
}

/**
 * Lezer Markdown parser extensions for the syntax this app supports beyond
 * CommonMark + GFM (inline/block math, YAML front matter, footnotes,
 * callouts...). The editor passes them to `markdown({ extensions })` in every
 * mode so the syntax tree is the same for source highlighting and live preview.
 */
export const markdownParserExtensions: MarkdownExtension = parserExtensions;

export function livePreview(options: LivePreviewOptions = {}): Extension {
  return [liveOptions.of(resolveOptions(options)), revealField, blockField, enterBlocksOnVerticalMotion, viewExtensions, livePreviewTheme];
}

export { toggleCheckboxAt } from "./widgets";
