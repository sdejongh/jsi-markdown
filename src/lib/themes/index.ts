/**
 * Render themes: the look of the rendered Markdown (preview and exports).
 * CONTRACT - keep these exports.
 *
 * A theme is one CSS file whose rules are ALL scoped under `.markdown-body`
 * and that styles the DOM vocabulary documented in `$lib/markdown/index.ts`
 * (including highlight.js token classes, callouts, footnotes, task lists,
 * tables, TOC, math and mermaid containers). Themes must not load remote
 * resources (no @import url(...), no web fonts from a CDN).
 */
export interface RenderTheme {
  id: string;
  /** Display name (proper noun, not translated). */
  name: string;
  /** i18n key of a one-line description. */
  description: string;
  /** `auto` themes adapt to light/dark through `.markdown-body[data-scheme="dark"]`. */
  scheme: "light" | "dark" | "auto";
}

export const renderThemes: RenderTheme[] = [];

/** CSS text of a theme (lazy-loaded). Falls back to the default theme for unknown ids. */
export async function loadThemeCss(_id: string): Promise<string> {
  return "";
}

/** Page background colour of a theme for a scheme (used for the preview pane and exports). */
export function themeBackground(_id: string, _scheme: "light" | "dark"): string {
  return "#ffffff";
}
