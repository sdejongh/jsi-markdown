/**
 * Render themes: the look of the rendered Markdown (preview and exports).
 * CONTRACT - keep these exports.
 *
 * A theme is one CSS file whose rules are ALL scoped under `.markdown-body`
 * and that styles the DOM vocabulary documented in `$lib/markdown/index.ts`
 * (including highlight.js token classes, callouts, footnotes, task lists,
 * tables, TOC, math and mermaid containers). Themes must not load remote
 * resources (no @import url(...), no web fonts from a CDN).
 *
 * Layout: `css/base.css` is the shared structural stylesheet written against
 * `--md-*` custom properties; `css/<id>.css` holds the palette and the
 * overrides of one theme. Each file is a lazily loaded chunk.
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

export const DEFAULT_THEME_ID = "github";

export const renderThemes: RenderTheme[] = [
  { id: "github", name: "GitHub", description: "themes.github", scheme: "auto" },
  { id: "clean", name: "Clean", description: "themes.clean", scheme: "auto" },
  { id: "academic", name: "Academic", description: "themes.academic", scheme: "light" },
  { id: "book", name: "Book", description: "themes.book", scheme: "auto" },
  { id: "newsprint", name: "Newsprint", description: "themes.newsprint", scheme: "light" },
  { id: "solarized", name: "Solarized", description: "themes.solarized", scheme: "auto" },
  { id: "nord", name: "Nord", description: "themes.nord", scheme: "dark" },
  { id: "dracula", name: "Dracula", description: "themes.dracula", scheme: "dark" },
  { id: "terminal", name: "Terminal", description: "themes.terminal", scheme: "dark" },
];

const loaders: Record<string, () => Promise<{ default: string }>> = {
  github: () => import("./css/github.css?raw"),
  clean: () => import("./css/clean.css?raw"),
  academic: () => import("./css/academic.css?raw"),
  book: () => import("./css/book.css?raw"),
  newsprint: () => import("./css/newsprint.css?raw"),
  solarized: () => import("./css/solarized.css?raw"),
  nord: () => import("./css/nord.css?raw"),
  dracula: () => import("./css/dracula.css?raw"),
  terminal: () => import("./css/terminal.css?raw"),
};

/** Page backgrounds, kept in sync with the `--md-bg` values of the stylesheets (checked by a test). */
const backgrounds: Record<string, { light: string; dark: string }> = {
  github: { light: "#ffffff", dark: "#0d1117" },
  clean: { light: "#ffffff", dark: "#121418" },
  academic: { light: "#ffffff", dark: "#ffffff" },
  book: { light: "#fbf7ee", dark: "#1c1a16" },
  newsprint: { light: "#f3eee0", dark: "#f3eee0" },
  solarized: { light: "#fdf6e3", dark: "#002b36" },
  nord: { light: "#2e3440", dark: "#2e3440" },
  dracula: { light: "#282a36", dark: "#282a36" },
  terminal: { light: "#0b100c", dark: "#0b100c" },
};

const cache = new Map<string, Promise<string>>();

/** CSS text of a theme, shared base included (lazy-loaded). Unknown ids fall back to the default theme. */
export function loadThemeCss(id: string): Promise<string> {
  const key = Object.hasOwn(loaders, id) ? id : DEFAULT_THEME_ID;
  let css = cache.get(key);
  if (!css) {
    css = Promise.all([import("./css/base.css?raw"), loaders[key]()]).then(
      ([base, theme]) => `${base.default}\n${theme.default}`,
    );
    css.catch(() => cache.delete(key));
    cache.set(key, css);
  }
  return css;
}

/** Page background colour of a theme for a scheme (used for the preview pane and exports). */
export function themeBackground(id: string, scheme: "light" | "dark"): string {
  const entry = backgrounds[Object.hasOwn(backgrounds, id) ? id : DEFAULT_THEME_ID];
  return entry[scheme];
}
