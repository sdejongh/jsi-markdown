/**
 * The CodeMirror extension set of the editor, with one `Compartment` per
 * settings-driven part so it can be reconfigured without recreating states.
 */
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { history, indentLess, indentMore, standardKeymap } from "@codemirror/commands";
import { markdown, markdownKeymap, markdownLanguage } from "@codemirror/lang-markdown";
import {
  bracketMatching,
  codeFolding,
  foldGutter,
  indentUnit,
  syntaxHighlighting,
  syntaxTree,
} from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { highlightSelectionMatches, search } from "@codemirror/search";
import {
  Compartment,
  countColumn,
  EditorSelection,
  EditorState,
  Prec,
  RangeSetBuilder,
  type Extension,
  type StateEffect,
} from "@codemirror/state";
import {
  crosshairCursor,
  Decoration,
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  rectangularSelection,
  ViewPlugin,
  type Command,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import { styleTags } from "@lezer/highlight";
import type { MarkdownConfig } from "@lezer/markdown";
import type { ViewMode } from "../core/types";
import { editorKeymapExtension } from "../keymaps";
import { livePreview, markdownParserExtensions, type LivePreviewOptions } from "./live";
import { createSearchPanel } from "./search-panel";
import { editorTheme, markdownHighlightStyle, mdTags } from "./theme";

/** Everything the extension set depends on (a flat, comparable snapshot of the settings). */
export interface EditorConfig {
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  tabSize: number;
  insertSpaces: boolean;
  wordWrap: boolean;
  lineNumbers: boolean;
  highlightActiveLine: boolean;
  autoCloseBrackets: boolean;
  spellcheck: boolean;
  maxLineWidth: number;
  viewMode: ViewMode;
  math: boolean;
  mermaid: boolean;
  /** Translated CodeMirror phrases (search panel, folding...). */
  phrases: Record<string, string>;
}

export const defaultEditorConfig: EditorConfig = {
  fontFamily: "",
  fontSize: 14,
  lineHeight: 1.6,
  tabSize: 2,
  insertSpaces: true,
  wordWrap: true,
  lineNumbers: true,
  highlightActiveLine: true,
  autoCloseBrackets: true,
  spellcheck: false,
  maxLineWidth: 0,
  viewMode: "split",
  math: true,
  mermaid: true,
  phrases: {},
};

export interface EditorHooks {
  /** Options handed to `livePreview()`: functions must be stable. */
  live: Pick<LivePreviewOptions, "resolveImageUrl" | "openLink">;
  /** Extra extensions (update listener, DOM handlers...). */
  extra: Extension;
}

/** A compartment whose content is rebuilt only when its part of the config changes. */
class Slot {
  readonly compartment = new Compartment();
  #key: string | null = null;
  #value: Extension = [];

  constructor(
    private readonly select: (config: EditorConfig) => unknown,
    private readonly build: (config: EditorConfig) => Extension,
  ) {}

  get(config: EditorConfig): Extension {
    const key = JSON.stringify(this.select(config));
    if (key !== this.#key) {
      this.#key = key;
      this.#value = this.build(config);
    }
    return this.#value;
  }
}

// --- Markdown structure decorations (source/split modes) --------------------

const codeLine = Decoration.line({ class: "jsi-code" });
const codeFirst = Decoration.line({ class: "jsi-code jsi-code-first" });
const codeLast = Decoration.line({ class: "jsi-code jsi-code-last" });
const codeOnly = Decoration.line({ class: "jsi-code jsi-code-first jsi-code-last" });
const quoteLine = Decoration.line({ class: "jsi-quote" });
const headingLine = Decoration.line({ class: "jsi-heading" });
const inlineCode = Decoration.mark({ class: "jsi-inline-code" });

function structureDecorations(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const { state } = view;
  const tree = syntaxTree(state);
  // Line decorations must be added in document order: collect per line first.
  const lines = new Map<number, Decoration>();
  const marks: { from: number; to: number }[] = [];
  for (const { from, to } of view.visibleRanges) {
    tree.iterate({
      from,
      to,
      enter: (node) => {
        const name = node.name;
        if (name === "FencedCode" || name === "CodeBlock") {
          const first = state.doc.lineAt(node.from).number;
          const last = state.doc.lineAt(node.to).number;
          const start = Math.max(first, state.doc.lineAt(from).number);
          const end = Math.min(last, state.doc.lineAt(to).number);
          for (let n = start; n <= end; n++) {
            const deco = first === last ? codeOnly : n === first ? codeFirst : n === last ? codeLast : codeLine;
            lines.set(state.doc.line(n).from, deco);
          }
          return false;
        }
        if (name === "Blockquote") {
          const start = Math.max(node.from, from);
          const end = Math.min(node.to, to);
          for (let pos = state.doc.lineAt(start).from; pos <= end; ) {
            const line = state.doc.lineAt(pos);
            if (!lines.has(line.from)) lines.set(line.from, quoteLine);
            pos = line.to + 1;
          }
          return undefined;
        }
        if (/^ATXHeading\d$/.test(name)) {
          lines.set(state.doc.lineAt(node.from).from, headingLine);
          return undefined;
        }
        if (name === "InlineCode") {
          if (!marks.length || marks[marks.length - 1].from !== node.from) marks.push({ from: node.from, to: node.to });
          return false;
        }
        return undefined;
      },
    });
  }
  // Merge line and mark decorations in position order.
  const lineEntries = [...lines.entries()].sort((a, b) => a[0] - b[0]);
  let m = 0;
  for (const [pos, deco] of lineEntries) {
    while (m < marks.length && marks[m].from < pos) {
      builder.add(marks[m].from, marks[m].to, inlineCode);
      m++;
    }
    builder.add(pos, pos, deco);
  }
  for (; m < marks.length; m++) builder.add(marks[m].from, marks[m].to, inlineCode);
  return builder.finish();
}

const markdownStructure = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = structureDecorations(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.viewportChanged || syntaxTree(update.startState) !== syntaxTree(update.state)) {
        this.decorations = structureDecorations(update.view);
      }
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

/** Give list/task/heading marks their own highlight tags (they all share `processingInstruction` upstream). */
const markdownStyleExtension: MarkdownConfig = {
  props: [
    styleTags({
      ListMark: mdTags.listMark,
      TaskMarker: mdTags.taskMarker,
      HeaderMark: mdTags.headerMark,
    }),
  ],
};

// --- Typing helpers -----------------------------------------------------------

const WRAP_PAIRS: Record<string, string> = { "*": "*", _: "_", "~": "~", "`": "`", $: "$" };

/** Typing a markup character with a non-empty selection wraps the selection instead of replacing it. */
const wrapSelectionOnType = EditorView.inputHandler.of((view, _from, _to, text) => {
  const close = WRAP_PAIRS[text];
  const { state } = view;
  if (!close || state.readOnly || state.selection.ranges.some((range) => range.empty)) return false;
  view.dispatch(
    state.changeByRange((range) => ({
      changes: [
        { from: range.from, insert: text },
        { from: range.to, insert: close },
      ],
      range: EditorSelection.range(range.anchor + 1, range.head + 1),
    })),
    { userEvent: "input.type", scrollIntoView: true },
  );
  return true;
});

/** Insert indentation up to the next tab stop (spaces or a tab, following `indentUnit`). */
const insertIndentation: Command = (view) => {
  const { state } = view;
  if (state.readOnly) return false;
  const unit = state.facet(indentUnit);
  view.dispatch(
    state.changeByRange((range) => {
      let insert = "\t";
      if (unit !== "\t") {
        const line = state.doc.lineAt(range.from);
        const column = countColumn(line.text.slice(0, range.from - line.from), state.tabSize);
        insert = " ".repeat(state.tabSize - (column % state.tabSize));
      }
      return {
        changes: { from: range.from, to: range.to, insert },
        range: EditorSelection.cursor(range.from + insert.length),
      };
    }),
    { scrollIntoView: true, userEvent: "input" },
  );
  return true;
};

const LIST_LINE = /^\s*(?:[-*+]|\d{1,9}[.)])(?:\s|$)/;

/** Tab: indent list items and multi-line selections, otherwise insert indentation. */
const tabKeymap = keymap.of([
  {
    key: "Tab",
    run: (view) => {
      const { state } = view;
      const multiLine = state.selection.ranges.some(
        (r) => state.doc.lineAt(r.from).number !== state.doc.lineAt(r.to).number,
      );
      const inList = state.selection.ranges.every((r) => LIST_LINE.test(state.doc.lineAt(r.head).text));
      if (multiLine || inList) return indentMore(view);
      return insertIndentation(view);
    },
    shift: indentLess,
  },
]);

// --- Slots ----------------------------------------------------------------------

function cssVars(config: EditorConfig): string {
  const live = config.viewMode === "live";
  const family = config.fontFamily.trim() || (live ? "var(--font-ui)" : "var(--font-mono)");
  let style = `--jsi-editor-font: ${family}; --jsi-editor-size: ${config.fontSize}px; --jsi-editor-line-height: ${config.lineHeight};`;
  if (config.maxLineWidth > 0) style += ` --jsi-editor-max-width: ${config.maxLineWidth}ch;`;
  return style.replace(/[<>]/g, "");
}

export function createSlots(hooks: EditorHooks) {
  return {
    appearance: new Slot(
      (c) => [c.fontFamily, c.fontSize, c.lineHeight, c.maxLineWidth, c.viewMode === "live"],
      (c) =>
        EditorView.editorAttributes.of({
          style: cssVars(c),
          class: [c.maxLineWidth > 0 ? "jsi-limited" : "", `jsi-mode-${c.viewMode === "live" ? "live" : "source"}`]
            .filter(Boolean)
            .join(" "),
        }),
    ),
    indentation: new Slot(
      (c) => [c.tabSize, c.insertSpaces],
      (c) => [
        EditorState.tabSize.of(c.tabSize),
        indentUnit.of(c.insertSpaces ? " ".repeat(Math.max(1, c.tabSize)) : "\t"),
      ],
    ),
    wrap: new Slot((c) => c.wordWrap, (c) => (c.wordWrap ? EditorView.lineWrapping : [])),
    // Live mode is a document-like surface: no gutters and no active-line band
    // (line numbers would show gaps wherever blocks are rendered as widgets).
    gutters: new Slot(
      (c) => [c.lineNumbers, c.highlightActiveLine, c.viewMode === "live"],
      (c) =>
        c.lineNumbers && c.viewMode !== "live"
          ? [lineNumbers(), foldGutter(), c.highlightActiveLine ? highlightActiveLineGutter() : []]
          : [],
    ),
    activeLine: new Slot(
      (c) => [c.highlightActiveLine, c.viewMode === "live"],
      (c) => (c.highlightActiveLine && c.viewMode !== "live" ? highlightActiveLine() : []),
    ),
    brackets: new Slot(
      (c) => c.autoCloseBrackets,
      (c) =>
        c.autoCloseBrackets
          ? [
              closeBrackets(),
              EditorState.languageData.of(() => [{ closeBrackets: { brackets: ["(", "[", "{"] } }]),
              // Above the standard Backspace so deleting "(" also deletes its ")".
              Prec.high(keymap.of(closeBracketsKeymap)),
              wrapSelectionOnType,
            ]
          : [],
    ),
    spellcheck: new Slot(
      (c) => c.spellcheck,
      (c) =>
        EditorView.contentAttributes.of({
          spellcheck: c.spellcheck ? "true" : "false",
          autocorrect: "off",
          autocapitalize: "off",
        }),
    ),
    mode: new Slot(
      (c) => [c.viewMode === "live", c.math, c.mermaid],
      (c) =>
        c.viewMode === "live"
          ? livePreview({ ...hooks.live, math: c.math, mermaid: c.mermaid })
          : markdownStructure,
    ),
    phrases: new Slot((c) => c.phrases, (c) => EditorState.phrases.of(c.phrases)),
  };
}

export type Slots = ReturnType<typeof createSlots>;

let presetKeymap: Extension | null = null;

/** The full extension set of a document state. */
export function buildExtensions(slots: Slots, config: EditorConfig, hooks: EditorHooks): Extension {
  // One instance shared by every document state; it reconfigures itself on settings changes.
  presetKeymap ??= Prec.highest(editorKeymapExtension());
  return [
    // Preset key handling (Vim/Emacs, preset specific editing keys) wins over everything.
    presetKeymap,
    markdown({
      base: markdownLanguage,
      codeLanguages: languages,
      extensions: [markdownParserExtensions, markdownStyleExtension],
      addKeymap: false,
    }),
    syntaxHighlighting(markdownHighlightStyle),
    editorTheme,
    history(),
    drawSelection(),
    dropCursor(),
    highlightSpecialChars(),
    EditorState.allowMultipleSelections.of(true),
    rectangularSelection(),
    crosshairCursor(),
    bracketMatching(),
    codeFolding(),
    search({ top: true, createPanel: createSearchPanel }),
    highlightSelectionMatches({ minSelectionLength: 2, maxMatches: 500 }),
    Prec.high(keymap.of(markdownKeymap)),
    tabKeymap,
    keymap.of(standardKeymap),
    ...Object.values(slots).map((slot) => slot.compartment.of(slot.get(config))),
    hooks.extra,
  ];
}

/** Compartment reconfigurations needed to bring `state` up to date with `config`. */
export function reconfigureEffects(slots: Slots, state: EditorState, config: EditorConfig): StateEffect<unknown>[] {
  const effects: StateEffect<unknown>[] = [];
  for (const slot of Object.values(slots)) {
    const value = slot.get(config);
    if (slot.compartment.get(state) !== value) effects.push(slot.compartment.reconfigure(value));
  }
  return effects;
}
