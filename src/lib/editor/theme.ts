/**
 * Editor look: a static CodeMirror theme and a highlight style that only use
 * the design tokens of `src/app.css`, so light/dark (and future themes) switch
 * with CSS alone. Font settings arrive as CSS variables set on the editor
 * element (`--jsi-editor-*`, see `extensions.ts`).
 */
import { HighlightStyle } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { Tag, tags as t } from "@lezer/highlight";

/** Custom tags given to Markdown nodes (see `markdownStyleExtension`). */
export const mdTags = {
  listMark: Tag.define(),
  taskMarker: Tag.define(),
  headerMark: Tag.define(),
};

export const markdownHighlightStyle = HighlightStyle.define([
  // Headings: larger and bolder, even in source mode.
  { tag: t.heading, fontWeight: "700", color: "var(--syntax-heading)" },
  { tag: t.heading1, fontSize: "1.6em", fontWeight: "750", letterSpacing: "-0.01em" },
  { tag: t.heading2, fontSize: "1.38em", fontWeight: "700", letterSpacing: "-0.005em" },
  { tag: t.heading3, fontSize: "1.2em", fontWeight: "700" },
  { tag: t.heading4, fontSize: "1.08em", fontWeight: "700" },
  { tag: t.heading5, fontWeight: "700" },
  { tag: t.heading6, fontWeight: "700", color: "var(--color-text-muted)" },

  { tag: t.strong, fontWeight: "700", color: "var(--syntax-strong)" },
  { tag: t.emphasis, fontStyle: "italic", color: "var(--syntax-emphasis)" },
  { tag: t.strikethrough, textDecoration: "line-through", textDecorationColor: "var(--syntax-meta)" },
  { tag: t.link, color: "var(--syntax-link)" },
  { tag: t.url, color: "var(--syntax-url)", textDecoration: "underline", textDecorationColor: "var(--color-border-strong)", textUnderlineOffset: "0.18em" },
  { tag: t.quote, color: "var(--syntax-quote)" },
  { tag: t.monospace, fontFamily: "var(--font-mono)" },
  { tag: t.contentSeparator, color: "var(--syntax-meta)", fontWeight: "700" },
  { tag: t.labelName, color: "var(--syntax-meta)" },
  { tag: t.escape, color: "var(--syntax-meta)" },
  { tag: t.character, color: "var(--syntax-tag)" },
  { tag: t.angleBracket, color: "var(--syntax-meta)" },
  { tag: t.tagName, color: "var(--syntax-tag)" },
  { tag: t.attributeName, color: "var(--syntax-type)" },
  { tag: t.attributeValue, color: "var(--syntax-string)" },
  { tag: t.special(t.content), fontSize: "0.85em" },

  // Code inside fenced blocks (any language).
  { tag: t.keyword, color: "var(--syntax-keyword)" },
  { tag: [t.controlKeyword, t.moduleKeyword, t.definitionKeyword, t.operatorKeyword], color: "var(--syntax-keyword)" },
  { tag: [t.string, t.special(t.string), t.regexp], color: "var(--syntax-string)" },
  { tag: [t.number, t.integer, t.float], color: "var(--syntax-number)" },
  { tag: [t.bool, t.null, t.atom, t.constant(t.name), t.standard(t.name)], color: "var(--syntax-constant)" },
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: "var(--syntax-comment)", fontStyle: "italic" },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.macroName], color: "var(--syntax-function)" },
  { tag: [t.typeName, t.className, t.namespace], color: "var(--syntax-type)" },
  { tag: [t.variableName, t.propertyName], color: "var(--syntax-variable)" },
  { tag: [t.operator, t.punctuation, t.separator, t.bracket], color: "var(--syntax-operator)" },
  { tag: [t.meta, t.annotation], color: "var(--syntax-meta)" },
  { tag: t.invalid, color: "var(--color-danger)" },
  { tag: [t.inserted], color: "var(--color-success)" },
  { tag: [t.deleted], color: "var(--color-danger)" },

  // Markup characters: dimmed. Defined last so they win over the heading colour.
  { tag: t.processingInstruction, color: "var(--syntax-meta)", fontWeight: "400" },
  { tag: mdTags.headerMark, color: "var(--syntax-meta)", fontWeight: "500" },
  { tag: mdTags.listMark, color: "var(--syntax-list-marker)", fontWeight: "600" },
  { tag: mdTags.taskMarker, color: "var(--syntax-list-marker)", fontFamily: "var(--font-mono)" },
]);

export const editorTheme = EditorView.theme({
  "&": {
    height: "100%",
    color: "var(--editor-fg)",
    backgroundColor: "var(--editor-bg)",
    fontSize: "var(--jsi-editor-size, 14px)",
  },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": {
    fontFamily: "var(--jsi-editor-font, var(--font-mono))",
    lineHeight: "var(--jsi-editor-line-height, 1.6)",
    overflow: "auto",
    scrollbarWidth: "thin",
    scrollbarColor: "var(--color-border-strong) transparent",
  },
  ".cm-content": {
    padding: "var(--space-6) 0 40vh",
    caretColor: "var(--editor-cursor)",
  },
  ".cm-line": { padding: "0 var(--space-6) 0 var(--space-4)" },
  "&.jsi-limited .cm-content": {
    flexGrow: "0",
    flexShrink: "1",
    width: "100%",
    maxWidth: "calc(var(--jsi-editor-max-width) + 2.5rem)",
    marginInline: "auto",
  },
  "&.jsi-limited .cm-gutters": { position: "sticky" },
  // Live mode reads like a page: keep a comfortable measure unless the user set their own.
  "&.jsi-mode-live:not(.jsi-limited) .cm-content": {
    flexGrow: "0",
    flexShrink: "1",
    width: "100%",
    maxWidth: "52rem",
    marginInline: "auto",
  },

  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--editor-cursor)", borderLeftWidth: "2px" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection":
    { backgroundColor: "var(--editor-selection)" },
  ".cm-selectionBackground": { backgroundColor: "var(--editor-selection)" },
  "&.cm-focused .cm-selectionBackground": { backgroundColor: "var(--editor-selection)" },
  ".cm-activeLine": { backgroundColor: "var(--editor-active-line)" },
  ".cm-selectionMatch": { backgroundColor: "var(--editor-match)", borderRadius: "2px" },
  ".cm-searchMatch": {
    backgroundColor: "var(--editor-match)",
    borderRadius: "2px",
    boxShadow: "0 0 0 1px var(--editor-match)",
  },
  ".cm-searchMatch.cm-searchMatch-selected, .cm-searchMatch-selected .cm-selectionMatch": {
    backgroundColor: "var(--editor-match-selected)",
    boxShadow: "0 0 0 1px var(--editor-match-selected)",
  },
  "&.cm-focused .cm-matchingBracket": {
    backgroundColor: "var(--editor-bracket-match)",
    outline: "1px solid var(--editor-bracket-match)",
    borderRadius: "2px",
  },
  "&.cm-focused .cm-nonmatchingBracket": { backgroundColor: "var(--color-danger-subtle)" },

  ".cm-gutters": {
    backgroundColor: "var(--editor-bg)",
    color: "var(--editor-gutter-fg)",
    border: "none",
    fontFamily: "var(--font-mono)",
    fontSize: "0.85em",
    paddingTop: "0",
  },
  ".cm-lineNumbers .cm-gutterElement": { padding: "0 0.25rem 0 0.75rem", minWidth: "2.5em" },
  ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--editor-gutter-active-fg)" },
  ".cm-foldGutter .cm-gutterElement": {
    padding: "0 0.25rem",
    color: "var(--editor-gutter-fg)",
    opacity: "0",
    transition: "opacity var(--duration-normal) var(--ease-out)",
    cursor: "pointer",
  },
  ".cm-gutters:hover .cm-foldGutter .cm-gutterElement": { opacity: "1" },
  ".cm-foldPlaceholder": {
    backgroundColor: "var(--color-bg-muted)",
    border: "1px solid var(--color-border)",
    color: "var(--color-text-muted)",
    borderRadius: "var(--radius-sm)",
    padding: "0 0.4em",
    margin: "0 0.25em",
    fontFamily: "var(--font-ui)",
    fontSize: "0.8em",
  },

  // Markdown structure (source/split modes, see `markdownStructure`).
  ".cm-line.jsi-code": {
    backgroundColor: "var(--syntax-code-bg)",
    fontFamily: "var(--font-mono)",
    fontSize: "0.92em",
  },
  ".cm-line.jsi-code-first": { borderTopLeftRadius: "var(--radius-md)", borderTopRightRadius: "var(--radius-md)" },
  ".cm-line.jsi-code-last": { borderBottomLeftRadius: "var(--radius-md)", borderBottomRightRadius: "var(--radius-md)" },
  ".cm-line.jsi-code .cm-gutterElement": {},
  ".cm-line.jsi-quote": { boxShadow: "inset 3px 0 0 var(--color-border-strong)" },
  ".cm-line.jsi-heading": { paddingTop: "0.35em", paddingBottom: "0.1em" },
  ".jsi-inline-code": {
    color: "var(--syntax-code)",
    fontSize: "0.92em",
    backgroundColor: "var(--syntax-code-bg)",
    borderRadius: "var(--radius-sm)",
    padding: "0.1em 0",
  },

  // Panels (search).
  ".cm-panels": {
    backgroundColor: "var(--color-bg-subtle)",
    color: "var(--color-text)",
    fontFamily: "var(--font-ui)",
    fontSize: "var(--font-size-md)",
    lineHeight: "1.4",
  },
  ".cm-panels.cm-panels-top": { borderBottom: "1px solid var(--color-border)" },
  ".cm-panels.cm-panels-bottom": { borderTop: "1px solid var(--color-border)" },
  ".cm-panel.jsi-search": {
    display: "flex",
    flexDirection: "column",
    gap: "var(--space-1)",
    padding: "var(--space-2) var(--space-3)",
  },
  ".jsi-search-row": { display: "flex", alignItems: "center", gap: "var(--space-1)" },
  ".jsi-search-row[hidden]": { display: "none" },
  ".jsi-search-replace": { paddingLeft: "1.875rem" },
  ".jsi-search-box": {
    position: "relative",
    display: "flex",
    alignItems: "center",
    flex: "1 1 auto",
    maxWidth: "24rem",
    minWidth: "6rem",
    backgroundColor: "var(--color-bg)",
    border: "1px solid var(--color-border-strong)",
    borderRadius: "var(--radius-md)",
    height: "1.875rem",
    paddingRight: "0.125rem",
    transition: "border-color var(--duration-fast) var(--ease-out), box-shadow var(--duration-fast) var(--ease-out)",
  },
  ".jsi-search-box:focus-within": {
    borderColor: "var(--color-focus-ring)",
    boxShadow: "0 0 0 3px var(--color-accent-subtle)",
  },
  ".jsi-search-nomatch .jsi-search-row:first-child .jsi-search-box": {
    borderColor: "var(--color-danger)",
    boxShadow: "0 0 0 3px var(--color-danger-subtle)",
  },
  ".jsi-search .cm-textfield": {
    flex: "1",
    minWidth: "0",
    font: "inherit",
    fontSize: "var(--font-size-md)",
    color: "var(--color-text)",
    background: "transparent",
    border: "none",
    outline: "none",
    margin: "0",
    padding: "0 var(--space-2)",
    height: "100%",
  },
  ".jsi-search .cm-textfield::placeholder": { color: "var(--color-text-faint)" },
  ".cm-panel.jsi-search .jsi-search-button, .cm-panel.jsi-search input, .cm-panel.jsi-search [name=close]": {
    margin: "0",
    position: "static",
  },
  ".jsi-search-button": {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    flex: "none",
    font: "inherit",
    fontSize: "var(--font-size-sm)",
    color: "var(--color-text-muted)",
    background: "transparent",
    border: "1px solid transparent",
    borderRadius: "var(--radius-sm)",
    minWidth: "1.75rem",
    height: "1.75rem",
    padding: "0",
    margin: "0",
    cursor: "pointer",
    transition: "background var(--duration-fast) var(--ease-out), color var(--duration-fast) var(--ease-out)",
  },
  ".jsi-search-button:hover": { backgroundColor: "var(--color-bg-hover)", color: "var(--color-text)" },
  ".jsi-search-button:active": { backgroundColor: "var(--color-bg-active)" },
  ".jsi-search-button:focus-visible": { outline: "2px solid var(--color-focus-ring)", outlineOffset: "-1px" },
  ".jsi-search-toggle": {
    minWidth: "1.5rem",
    height: "1.375rem",
    fontFamily: "var(--font-mono)",
    fontSize: "var(--font-size-xs)",
    fontWeight: "600",
  },
  ".jsi-search-toggle[aria-pressed=true]": {
    color: "var(--color-accent)",
    backgroundColor: "var(--color-accent-subtle)",
    borderColor: "color-mix(in srgb, var(--color-accent) 45%, transparent)",
  },
  ".jsi-search-expand svg": { transition: "transform var(--duration-normal) var(--ease-out)" },
  ".jsi-search-expand[aria-expanded=true] svg": { transform: "rotate(90deg)" },
  ".jsi-search-text-button": {
    padding: "0 var(--space-3)",
    color: "var(--color-text)",
    border: "1px solid var(--color-border-strong)",
    backgroundColor: "var(--color-bg)",
  },
  ".jsi-search-close": { marginLeft: "auto" },
  ".jsi-search-count": {
    flex: "none",
    maxWidth: "9rem",
    overflow: "hidden",
    textOverflow: "ellipsis",
    padding: "0 var(--space-2)",
    fontSize: "var(--font-size-sm)",
    color: "var(--color-text-faint)",
    fontVariantNumeric: "tabular-nums",
    whiteSpace: "nowrap",
  },
  ".jsi-search-nomatch .jsi-search-count": { color: "var(--color-danger)" },

  ".cm-tooltip": {
    backgroundColor: "var(--color-bg-elevated)",
    color: "var(--color-text)",
    border: "1px solid var(--color-border)",
    borderRadius: "var(--radius-md)",
    boxShadow: "var(--shadow-md)",
    fontFamily: "var(--font-ui)",
  },
});
