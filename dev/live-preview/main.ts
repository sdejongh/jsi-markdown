/**
 * Dev-only harness for the live preview extension (not part of the build).
 * Run `bun run dev -- --port 1432` and open http://localhost:1432/dev/live-preview/
 */
import "../../src/app.css";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView, drawSelection, highlightActiveLine, keymap, rectangularSelection } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { search, searchKeymap, highlightSelectionMatches } from "@codemirror/search";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { languages } from "@codemirror/language-data";
import { tags as t } from "@lezer/highlight";
import { vim } from "@replit/codemirror-vim";
import { emacs } from "@replit/codemirror-emacs";
import { livePreview, markdownParserExtensions } from "../../src/lib/editor/live";

const highlight = HighlightStyle.define([
  { tag: t.heading, color: "var(--syntax-heading)", fontWeight: "700" },
  { tag: t.strong, fontWeight: "700" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strikethrough, textDecoration: "line-through" },
  { tag: [t.link, t.url], color: "var(--syntax-link)" },
  { tag: t.monospace, color: "var(--syntax-code)" },
  { tag: [t.processingInstruction, t.meta], color: "var(--syntax-meta)" },
  { tag: t.quote, color: "var(--syntax-quote)" },
  { tag: t.keyword, color: "var(--syntax-keyword)" },
  { tag: [t.string, t.special(t.string)], color: "var(--syntax-string)" },
  { tag: t.number, color: "var(--syntax-number)" },
  { tag: t.comment, color: "var(--syntax-comment)", fontStyle: "italic" },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: "var(--syntax-function)" },
  { tag: [t.typeName, t.className], color: "var(--syntax-type)" },
  { tag: t.operator, color: "var(--syntax-operator)" },
  { tag: [t.bool, t.null, t.atom], color: "var(--syntax-constant)" },
  { tag: t.labelName, color: "var(--syntax-tag)" },
]);

const baseTheme = EditorView.theme({
  "&": { color: "var(--editor-fg)", backgroundColor: "var(--editor-bg)" },
  ".cm-cursor": { borderLeftColor: "var(--editor-cursor)", borderLeftWidth: "2px" },
  ".cm-selectionBackground, &.cm-focused .cm-selectionBackground": { backgroundColor: "var(--editor-selection) !important" },
  ".cm-activeLine": { backgroundColor: "var(--editor-active-line)" },
  ".cm-searchMatch": { backgroundColor: "var(--editor-match)" },
  "&.cm-focused": { outline: "none" },
});

const SAMPLE = `---
title: Live preview tour
author: JSI
tags:
  - markdown
  - editor
---

# Live preview tour

Setext heading level 2
----------------------

Text with **strong**, *emphasis*, ***both***, ~~strikethrough~~, ==highlight==, \`inline code\`,
an escaped \\*star\\*, H~2~O and x^2^, a [link](https://example.com "Example"), a reference
[link][ref], an autolink <https://codemirror.net> and a bare URL https://jsi.example.org.
Emoji :rocket: :tada: and a footnote[^1]. Raw <kbd>HTML</kbd> stays as source.

[ref]: https://example.com/reference

## Lists

- First item with a long enough line to wrap around when the editor is narrow, so the hanging indent can be checked.
- Second item
  - Nested item with **bold**
    - Third level
  continuation line of the second item
- [ ] An open task
- [x] A finished task that also has a rather long description that wraps onto the next line

1. Ordered one
2. Ordered two
10. Ordered ten

### Quotes and callouts

> A plain quote with *style*.
> > Nested quote.

> [!NOTE]
> Notes carry an icon and a coloured rule.

> [!WARNING] Custom title
> Be careful with **this**.

> [!TIP]
> Tips are green.

#### Code

\`\`\`ts
// TypeScript keeps its highlighting
function greet(name: string): string {
  return \`Hello \${name}\`;
}
\`\`\`

    indented code block

---

#### Tables

| Left | Center | Right |
| :--- | :----: | ----: |
| **bold** | \`code\` | 1.00 |
| [link](https://example.com) | $x^2$ | 22.50 |
| ~~old~~ |  | 333 |

#### Math

Inline $e^{i\\pi} + 1 = 0$ and a block:

$$
\\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}
$$

Broken math: $\\frac{1}{$ stays readable.

#### Diagram

\`\`\`mermaid
graph LR
  A[Write] --> B{Live?}
  B -->|yes| C[Rendered]
  B -->|no| D[Source]
\`\`\`

#### Images

![Sample image](./assets/sample.svg)

Inline ![tiny](./assets/sample.svg) image and a broken one: ![missing picture](./assets/missing.png)

##### Heading five
###### Heading six

[^1]: The footnote text.
    With an indented second paragraph line.
`;

function bigDocument(lines: number): string {
  const out: string[] = [];
  let i = 0;
  while (out.length < lines) {
    i++;
    out.push(`## Section ${i}`, "", `Paragraph ${i} with **bold**, *italic*, \`code\` and a [link](https://example.com/${i}).`, "");
    if (i % 3 === 0) out.push("| A | B | C |", "| - | :-: | -: |", `| ${i} | **x** | $y_${i}$ |`, "| 2 | 3 | 4 |", "");
    if (i % 4 === 0) out.push("```js", `const x${i} = ${i};`, "console.log(x);", "```", "");
    if (i % 5 === 0) out.push("- [ ] task", "- [x] done", "  - nested", "");
    if (i % 7 === 0) out.push("$$", `\\sum_{k=1}^{${i}} k`, "$$", "");
    if (i % 11 === 0) out.push("> [!TIP]", "> A callout with `code`.", "");
  }
  return out.join("\n");
}

const live = new Compartment();
const wrap = new Compartment();
const ro = new Compartment();
const keys = new Compartment();
const status = document.getElementById("status")!;

const view = new EditorView({
  parent: document.getElementById("editor")!,
  state: EditorState.create({
    doc: SAMPLE,
    extensions: [
      keys.of([]),
      EditorState.allowMultipleSelections.of(true),
      history(),
      drawSelection(),
      rectangularSelection(),
      highlightActiveLine(),
      highlightSelectionMatches(),
      search(),
      keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap]),
      markdown({ base: markdownLanguage, codeLanguages: languages, extensions: [markdownParserExtensions] }),
      syntaxHighlighting(highlight),
      baseTheme,
      wrap.of(EditorView.lineWrapping),
      ro.of([]),
      live.of(
        livePreview({
          resolveImageUrl: (src) => new URL(src, location.href).href,
          openLink: (href) => {
            status.textContent = `openLink(${href})`;
          },
        }),
      ),
      EditorView.updateListener.of((u) => {
        if (u.docChanged || u.selectionSet) {
          const head = u.state.selection.main.head;
          const line = u.state.doc.lineAt(head);
          status.textContent = `Ln ${line.number}, Col ${head - line.from + 1} - ${u.state.doc.lines} lines`;
        }
      }),
    ],
  }),
});

(window as unknown as { lpView: EditorView }).lpView = view;

document.getElementById("theme")!.onclick = () => {
  const html = document.documentElement;
  html.dataset.theme = html.dataset.theme === "dark" ? "light" : "dark";
};
document.getElementById("big")!.onclick = () => {
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: bigDocument(10000) } });
};
document.getElementById("sample")!.onclick = () => {
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: SAMPLE } });
};
(document.getElementById("wrap") as HTMLInputElement).onchange = (e) => {
  view.dispatch({ effects: wrap.reconfigure((e.target as HTMLInputElement).checked ? EditorView.lineWrapping : []) });
};
(document.getElementById("live") as HTMLInputElement).onchange = (e) => {
  view.dispatch({ effects: live.reconfigure((e.target as HTMLInputElement).checked ? livePreview() : []) });
};
(document.getElementById("ro") as HTMLInputElement).onchange = (e) => {
  view.dispatch({ effects: ro.reconfigure((e.target as HTMLInputElement).checked ? EditorState.readOnly.of(true) : []) });
};
(document.getElementById("keys") as HTMLSelectElement).onchange = (e) => {
  const v = (e.target as HTMLSelectElement).value;
  view.dispatch({ effects: keys.reconfigure(v === "vim" ? vim() : v === "emacs" ? emacs() : []) });
  view.focus();
};
