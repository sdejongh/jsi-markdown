/**
 * Live preview styling. Only design tokens from `src/app.css` are used (with
 * fallbacks), so light and dark schemes both work. Sizes are in `em` so they
 * follow the editor font size chosen by the user.
 */
import { EditorView } from "@codemirror/view";

const accent = "var(--color-accent, #3b6cf6)";
const border = "var(--color-border, #e3e6eb)";
const borderStrong = "var(--color-border-strong, #cdd2da)";
const bgSubtle = "var(--color-bg-subtle, #f6f7f9)";
const muted = "var(--color-text-muted, #5b6474)";
const faint = "var(--color-text-faint, #8b93a1)";
const mono = "var(--font-mono, ui-monospace, monospace)";
const codeBg = "var(--syntax-code-bg, rgba(15, 23, 42, 0.05))";

const calloutColors: Record<string, [string, string]> = {
  note: [accent, "var(--color-accent-subtle, rgba(59, 108, 246, 0.12))"],
  tip: ["var(--color-success, #1f9d61)", "var(--color-success-subtle, rgba(31, 157, 97, 0.14))"],
  important: [
    "var(--syntax-keyword, #a626a4)",
    "color-mix(in srgb, var(--syntax-keyword, #a626a4) 12%, transparent)",
  ],
  warning: ["var(--color-warning, #b7791f)", "var(--color-warning-subtle, rgba(183, 121, 31, 0.14))"],
  caution: ["var(--color-danger, #d43d4f)", "var(--color-danger-subtle, rgba(212, 61, 79, 0.12))"],
};

const calloutRules: Record<string, Record<string, string>> = {};
for (const [kind, [fg, bg]] of Object.entries(calloutColors)) {
  calloutRules[`.cm-line.cm-lp-callout-${kind}`] = { "--lp-callout-fg": fg, "--lp-callout-bg": bg } as Record<string, string>;
}

const brokenIcon =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%238b93a1' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='3' y='3' width='18' height='18' rx='2'/%3E%3Ccircle cx='9' cy='9' r='2'/%3E%3Cpath d='m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21'/%3E%3Cpath d='m3 3 18 18'/%3E%3C/svg%3E\")";

export const livePreviewTheme = EditorView.baseTheme({
  /*
   * Reading-oriented defaults. This is a base theme: any `EditorView.theme`
   * rule of the editor core with the same selector wins. `--lp-line-pad`
   * must match the horizontal start padding of `.cm-line` (CodeMirror: 6px).
   */
  // Scoped to the root class that only exists while live preview is active:
  // base-theme rules stay in the page after the extension is removed, so an
  // unscoped `.cm-content` rule would leak into source mode.
  "&.cm-lp-root .cm-content": {
    fontFamily: "var(--lp-font, var(--font-ui, system-ui, sans-serif))",
  },
  "&.cm-lp-root .cm-line": {
    lineHeight: "1.65",
  },

  /* Block widgets nested in blockquotes / list items */
  "div.cm-lp-block-nested": {
    marginLeft: "calc(var(--lp-quote-depth, 0) * 0.9em + var(--lp-block-indent, 0ch))",
  },
  "div.cm-lp-block-nested.cm-lp-block-in-quote": {
    marginLeft: "0",
    paddingLeft: "calc(var(--lp-line-pad, 6px) + var(--lp-quote-depth, 1) * 0.9em + 0.25em + var(--lp-block-indent, 0ch))",
    backgroundImage: `repeating-linear-gradient(to right, ${borderStrong} 0 3px, transparent 3px 0.9em)`,
    backgroundSize: "calc(var(--lp-quote-depth, 1) * 0.9em) 100%",
    backgroundRepeat: "no-repeat",
    backgroundPosition: "var(--lp-line-pad, 6px) 0",
  },

  /* Rendered widgets inside a selection: the native selection is hidden in them. */
  ".cm-lp-table-wrap ::selection, .cm-lp-math ::selection, .cm-lp-diagram ::selection, .cm-lp-frontmatter ::selection, .cm-lp-image ::selection":
    { backgroundColor: "transparent" },
  ".cm-lp-selected": {
    backgroundColor: "var(--editor-selection, rgba(59, 108, 246, 0.2))",
    borderRadius: "var(--radius-sm, 0.25rem)",
  },
  ".cm-lp-image.cm-lp-selected img": { opacity: "0.75" },

  /* Headings */
  ".cm-line.cm-lp-heading": {
    color: "var(--syntax-heading, inherit)",
    fontWeight: "700",
    lineHeight: "1.3",
    letterSpacing: "-0.01em",
  },
  ".cm-line.cm-lp-h1": { fontSize: "1.9em", paddingTop: "0.55em", paddingBottom: "0.15em", letterSpacing: "-0.02em" },
  ".cm-line.cm-lp-h2": { fontSize: "1.5em", paddingTop: "0.5em", paddingBottom: "0.1em", letterSpacing: "-0.015em" },
  ".cm-line.cm-lp-h3": { fontSize: "1.25em", paddingTop: "0.45em", paddingBottom: "0.05em" },
  ".cm-line.cm-lp-h4": { fontSize: "1.1em", paddingTop: "0.4em" },
  ".cm-line.cm-lp-h5": { fontSize: "1em", paddingTop: "0.35em" },
  ".cm-line.cm-lp-h6": {
    fontSize: "0.9em",
    paddingTop: "0.35em",
    color: muted,
    textTransform: "uppercase",
    letterSpacing: "0.04em",
  },
  ".cm-line.cm-lp-setext-underline": { fontSize: "0.3em", lineHeight: "0.6" },
  ".cm-line.cm-lp-setext-underline-source, .cm-line.cm-lp-hr-source": { color: faint },

  /* Inline styles */
  ".cm-lp-strong": { fontWeight: "700", color: "var(--syntax-strong, inherit)" },
  ".cm-lp-em": { fontStyle: "italic", color: "var(--syntax-emphasis, inherit)" },
  ".cm-lp-strike": { textDecoration: "line-through", color: muted },
  ".cm-lp-highlight": {
    backgroundColor: "var(--color-warning-subtle, rgba(250, 204, 21, 0.3))",
    borderRadius: "0.2em",
    boxDecorationBreak: "clone",
    padding: "0.05em 0",
  },
  ".cm-lp-sup": { fontSize: "0.75em", position: "relative", top: "-0.45em" },
  ".cm-lp-sub": { fontSize: "0.75em", position: "relative", top: "0.25em" },
  ".cm-lp-inline-code": {
    fontFamily: mono,
    fontSize: "0.88em",
    color: "var(--syntax-code, #b4285a)",
    backgroundColor: codeBg,
    borderRadius: "var(--radius-sm, 0.25rem)",
    padding: "0.1em 0.3em",
    boxDecorationBreak: "clone",
  },
  ".cm-lp-inline-code-source": { padding: "0.1em 0" },

  /* Links */
  ".cm-lp-link": {
    color: "var(--syntax-link, #2f5de0)",
    textDecoration: "underline",
    textDecorationColor: "color-mix(in srgb, currentColor 35%, transparent)",
    textUnderlineOffset: "0.18em",
  },
  "&.cm-lp-mod .cm-lp-link": { cursor: "pointer", textDecorationColor: "currentColor" },
  ".cm-line.cm-lp-link-def": { color: faint, fontSize: "0.9em" },
  ".cm-lp-footnote-ref": {
    fontSize: "0.72em",
    position: "relative",
    top: "-0.5em",
    color: "var(--syntax-link, #2f5de0)",
    fontWeight: "600",
    padding: "0 0.1em",
  },
  ".cm-lp-footnote-def": { color: muted, fontSize: "0.85em", fontWeight: "600" },
  ".cm-lp-emoji": { fontFamily: "'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', sans-serif" },

  /* Images */
  ".cm-lp-image": { display: "inline-block", maxWidth: "100%", verticalAlign: "bottom", lineHeight: "0" },
  ".cm-lp-image img": {
    maxWidth: "100%",
    height: "auto",
    borderRadius: "var(--radius-md, 0.375rem)",
    display: "inline-block",
  },
  ".cm-lp-image-in-text": { verticalAlign: "middle" },
  ".cm-lp-image-in-text img": { maxHeight: "6em", width: "auto" },
  ".cm-lp-image-block": { display: "block", padding: "0.35em 0 0.5em var(--lp-line-pad, 6px)" },
  ".cm-lp-image-broken": {
    display: "inline-flex",
    alignItems: "center",
    gap: "0.4em",
    lineHeight: "1.4",
    padding: "0.15em 0.6em",
    border: `1px dashed ${borderStrong}`,
    borderRadius: "var(--radius-md, 0.375rem)",
    color: faint,
    fontSize: "0.9em",
    verticalAlign: "middle",
  },
  ".cm-lp-image-broken-icon": {
    width: "1.1em",
    height: "1.1em",
    flex: "none",
    backgroundImage: brokenIcon,
    backgroundSize: "contain",
    backgroundRepeat: "no-repeat",
  },
  ".cm-lp-image-source": { color: muted },
  ".cm-lp-image-alt": { fontStyle: "italic", color: muted },

  /* Block quotes and callouts */
  ".cm-line.cm-lp-quote": {
    "--lp-quote-pad": "calc(var(--lp-quote-depth, 1) * 0.9em + 0.25em)",
    paddingLeft: "calc(var(--lp-line-pad, 6px) + var(--lp-quote-pad))",
    color: "var(--syntax-quote, #5b6474)",
    backgroundImage: `repeating-linear-gradient(to right, ${borderStrong} 0 3px, transparent 3px 0.9em)`,
    backgroundSize: "calc(var(--lp-quote-depth, 1) * 0.9em) 100%",
    backgroundRepeat: "no-repeat",
    backgroundPosition: "var(--lp-line-pad, 6px) 0",
  },
  ".cm-line.cm-lp-callout": {
    "--lp-quote-pad": "calc(var(--lp-quote-depth, 1) * 0.9em + 0.35em)",
    paddingLeft: "calc(var(--lp-line-pad, 6px) + var(--lp-quote-pad))",
    paddingRight: "0.75em",
    backgroundColor: "var(--lp-callout-bg)",
    boxShadow: "inset 3px 0 0 var(--lp-callout-fg)",
    backgroundClip: "padding-box",
  },
  ".cm-line.cm-lp-callout-first": {
    paddingTop: "0.45em",
    borderTopRightRadius: "var(--radius-md, 0.375rem)",
  },
  ".cm-line.cm-lp-callout-last": {
    paddingBottom: "0.45em",
    borderBottomRightRadius: "var(--radius-md, 0.375rem)",
  },
  ".cm-line.cm-lp-callout-title": { color: "var(--lp-callout-fg)", fontWeight: "600" },
  ".cm-line.cm-lp-callout-title > span:not(.cm-lp-link):not(.cm-lp-inline-code)": { color: "inherit" },
  ".cm-lp-callout-icon": {
    display: "inline-flex",
    alignItems: "center",
    gap: "0.4em",
    color: "var(--lp-callout-fg)",
    marginRight: "0.4em",
    verticalAlign: "-0.15em",
  },
  ".cm-lp-callout-icon svg": { width: "1.05em", height: "1.05em", flex: "none" },
  ".cm-lp-callout-default-title": { fontWeight: "600" },
  ".cm-lp-callout-mark": { color: "var(--lp-callout-fg)", fontWeight: "600" },
  ...calloutRules,

  /* Lists */
  ".cm-line.cm-lp-list-line": {
    paddingLeft: "calc(var(--lp-line-pad, 6px) + var(--lp-quote-pad, 0px) + var(--lp-hang, 0px))",
    textIndent: "calc(-1 * var(--lp-hang, 0px))",
  },
  ".cm-lp-list-prefix": { display: "inline-block", textIndent: "0", whiteSpace: "pre" },
  ".cm-lp-ordered-prefix": { textAlign: "right" },
  ".cm-lp-bullet": { color: "transparent", position: "relative" },
  ".cm-lp-bullet::after": {
    position: "absolute",
    left: "-0.3em",
    right: "-0.3em",
    top: "0",
    bottom: "0",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    lineHeight: "1",
    fontSize: "1.15em",
    color: "var(--syntax-list-marker, #3b6cf6)",
    content: '"•"',
    fontWeight: "700",
  },
  ".cm-lp-bullet-1::after": { content: '"◦"' },
  ".cm-lp-bullet-2::after": { content: '"▪"', fontSize: "0.8em" },
  ".cm-lp-ordered-mark": {
    color: "var(--syntax-list-marker, #3b6cf6)",
    fontVariantNumeric: "tabular-nums",
    fontWeight: "600",
  },
  ".cm-lp-checkbox": {
    display: "inline-block",
    boxSizing: "border-box",
    width: "1.05em",
    height: "1.05em",
    marginRight: "0.55em",
    verticalAlign: "-0.17em",
    border: `1.5px solid ${borderStrong}`,
    borderRadius: "0.28em",
    background: "var(--color-bg, #fff)",
    cursor: "pointer",
    position: "relative",
    transition: "background-color 120ms, border-color 120ms",
  },
  ".cm-lp-checkbox:hover": { borderColor: accent },
  ".cm-lp-checkbox.cm-lp-checked": { background: accent, borderColor: accent },
  ".cm-lp-checkbox.cm-lp-checked::after": {
    content: '""',
    position: "absolute",
    left: "0.3em",
    top: "0.1em",
    width: "0.25em",
    height: "0.5em",
    border: "solid var(--color-accent-contrast, #fff)",
    borderWidth: "0 0.13em 0.13em 0",
    transform: "rotate(45deg)",
  },
  ".cm-lp-task-done": {
    color: faint,
    textDecoration: "line-through",
    textDecorationColor: "color-mix(in srgb, currentColor 60%, transparent)",
  },

  /* Horizontal rule */
  ".cm-line.cm-lp-hr": { position: "relative" },
  ".cm-line.cm-lp-hr::after": {
    content: '""',
    position: "absolute",
    left: "var(--lp-line-pad, 6px)",
    right: "2px",
    top: "50%",
    borderTop: `2px solid ${border}`,
  },

  /* Code blocks */
  ".cm-line.cm-lp-code": {
    fontFamily: mono,
    fontSize: "0.88em",
    lineHeight: "1.55",
    // Translucent so the selection layer drawn under the text stays visible.
    backgroundColor: codeBg,
    paddingLeft: "calc(var(--lp-line-pad, 6px) + 0.9em)",
    paddingRight: "0.9em",
    boxShadow: `inset 1px 0 0 ${border}, inset -1px 0 0 ${border}`,
  },
  ".cm-line.cm-lp-code-first": {
    paddingTop: "0.35em",
    borderTopLeftRadius: "var(--radius-md, 0.375rem)",
    borderTopRightRadius: "var(--radius-md, 0.375rem)",
    boxShadow: `inset 1px 0 0 ${border}, inset -1px 0 0 ${border}, inset 0 1px 0 ${border}`,
  },
  ".cm-line.cm-lp-code-last, .cm-line.cm-lp-code-last-open": {
    paddingBottom: "0.35em",
    borderBottomLeftRadius: "var(--radius-md, 0.375rem)",
    borderBottomRightRadius: "var(--radius-md, 0.375rem)",
    boxShadow: `inset 1px 0 0 ${border}, inset -1px 0 0 ${border}, inset 0 -1px 0 ${border}`,
  },
  ".cm-line.cm-lp-code-first.cm-lp-code-last": {
    boxShadow: `inset 0 0 0 1px ${border}`,
  },
  ".cm-line.cm-lp-code-fence": { fontSize: "0.72em", lineHeight: "1.4", color: faint },
  ".cm-line.cm-lp-code-fence.cm-lp-code-last": { fontSize: "0.4em", lineHeight: "1", paddingBottom: "0.5em" },
  ".cm-lp-code-lang": {
    fontFamily: "var(--font-ui, system-ui, sans-serif)",
    fontWeight: "600",
    letterSpacing: "0.04em",
    textTransform: "uppercase",
    color: faint,
  },
  ".cm-line.cm-lp-code-indented": { boxShadow: "none", borderRadius: "0" },

  /* Raw sources of rendered blocks (shown when the cursor is inside) */
  ".cm-line.cm-lp-table-source, .cm-line.cm-lp-math-source, .cm-line.cm-lp-frontmatter-source": {
    fontFamily: mono,
    fontSize: "0.88em",
  },
  ".cm-line.cm-lp-frontmatter-source": { color: muted },
  ".cm-lp-math-source": { fontFamily: mono, fontSize: "0.92em", color: "var(--syntax-code, #b4285a)" },

  /* Tables */
  ".cm-lp-table-wrap": {
    overflowX: "auto",
    padding: "0.4em 2px 0.5em var(--lp-line-pad, 6px)",
    cursor: "text",
  },
  ".cm-lp-table": {
    borderCollapse: "separate",
    borderSpacing: "0",
    fontSize: "0.95em",
    lineHeight: "1.5",
    border: `1px solid ${border}`,
    borderRadius: "var(--radius-md, 0.375rem)",
    overflow: "hidden",
  },
  ".cm-lp-table th, .cm-lp-table td": {
    padding: "0.35em 0.8em",
    borderBottom: `1px solid ${border}`,
    borderRight: `1px solid ${border}`,
    textAlign: "left",
    verticalAlign: "top",
    minWidth: "2em",
  },
  ".cm-lp-table th:last-child, .cm-lp-table td:last-child": { borderRight: "none" },
  ".cm-lp-table tbody tr:last-child td": { borderBottom: "none" },
  ".cm-lp-table th": { fontWeight: "600", backgroundColor: bgSubtle },
  ".cm-lp-table tbody tr:nth-child(even) td": {
    backgroundColor: "color-mix(in srgb, var(--color-bg-subtle, #f6f7f9) 55%, transparent)",
  },
  ".cm-lp-table code": {
    fontFamily: mono,
    fontSize: "0.88em",
    color: "var(--syntax-code, #b4285a)",
    backgroundColor: codeBg,
    borderRadius: "var(--radius-sm, 0.25rem)",
    padding: "0.1em 0.3em",
  },
  ".cm-lp-table mark": { backgroundColor: "var(--color-warning-subtle, rgba(250, 204, 21, 0.3))", color: "inherit" },
  ".cm-lp-table s": { color: muted },

  /* Math */
  ".cm-lp-math-inline": { padding: "0 0.1em" },
  ".cm-lp-math-display-inline": { display: "inline-block", verticalAlign: "middle" },
  ".cm-lp-math-block": {
    padding: "0.5em var(--lp-line-pad, 6px)",
    textAlign: "center",
    overflowX: "auto",
    overflowY: "hidden",
    cursor: "text",
  },
  ".cm-lp-math-block .katex-display": { margin: "0" },
  ".cm-lp-math-pending": { fontFamily: mono, fontSize: "0.9em", color: faint },
  ".cm-lp-math-error": {
    fontFamily: mono,
    fontSize: "0.85em",
    color: "var(--color-danger, #d43d4f)",
    backgroundColor: "var(--color-danger-subtle, rgba(212, 61, 79, 0.12))",
    borderRadius: "var(--radius-sm, 0.25rem)",
    padding: "0.1em 0.35em",
  },
  ".cm-lp-preview": {
    margin: "0.25em 2px 0.5em var(--lp-line-pad, 6px)",
    border: `1px dashed ${borderStrong}`,
    borderRadius: "var(--radius-md, 0.375rem)",
    backgroundColor: bgSubtle,
  },

  /* Mermaid */
  ".cm-lp-diagram": { padding: "0.5em var(--lp-line-pad, 6px)", cursor: "text" },
  ".cm-lp-diagram-body": { display: "flex", justifyContent: "center", overflowX: "auto" },
  ".cm-lp-diagram-body svg": { maxWidth: "100%", height: "auto" },
  ".cm-lp-diagram-pending": {
    borderRadius: "var(--radius-md, 0.375rem)",
    backgroundColor: bgSubtle,
  },
  ".cm-lp-diagram-error": {
    display: "block",
    whiteSpace: "pre-wrap",
    fontFamily: mono,
    fontSize: "0.82em",
    color: "var(--color-danger, #d43d4f)",
    backgroundColor: "var(--color-danger-subtle, rgba(212, 61, 79, 0.12))",
    borderRadius: "var(--radius-md, 0.375rem)",
    padding: "0.5em 0.75em",
  },

  /* Front matter */
  ".cm-lp-frontmatter": {
    display: "grid",
    gridTemplateColumns: "max-content 1fr",
    gap: "0.1em 1.1em",
    margin: "0.25em 2px 0.6em var(--lp-line-pad, 6px)",
    padding: "0.5em 0.8em",
    fontSize: "0.82em",
    lineHeight: "1.5",
    color: muted,
    backgroundColor: bgSubtle,
    border: `1px solid ${border}`,
    borderRadius: "var(--radius-md, 0.375rem)",
    cursor: "text",
  },
  ".cm-lp-fm-key": { color: faint, fontWeight: "600" },
  ".cm-lp-fm-value": { overflowWrap: "anywhere" },
  ".cm-lp-fm-raw": { gridColumn: "1 / -1", fontFamily: mono },
});
