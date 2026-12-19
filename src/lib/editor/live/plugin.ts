/**
 * View-side glue: the inline decoration plugin, pointer/focus tracking,
 * Ctrl/Cmd+click on links and theme observation.
 */
import { RangeSet, type Extension } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";
import type { SyntaxNode } from "@lezer/common";
import { blockField } from "./blocks";
import { buildInlineDecorations, normalizeLabel } from "./inline";
import { liveOptions, refreshLive, revealField, setFocused, setPointerDown } from "./state";

/* ------------------------------------------------------------------ */
/* Emoji table (lazy)                                                  */
/* ------------------------------------------------------------------ */

let emojiTable: Record<string, string> | null = null;
let emojiLoading: Promise<void> | null = null;

function loadEmoji(): Promise<void> {
  if (!emojiLoading)
    emojiLoading = import("markdown-it-emoji/lib/data/full.mjs").then(
      (m) => {
        emojiTable = m.default;
      },
      () => {
        emojiTable = {};
      },
    );
  return emojiLoading;
}

/* ------------------------------------------------------------------ */
/* Inline decorations                                                  */
/* ------------------------------------------------------------------ */

class InlinePlugin {
  decorations: DecorationSet;
  atomic: DecorationSet = Decoration.none;
  private stale = false;

  constructor(readonly view: EditorView) {
    this.decorations = this.build();
  }

  update(u: ViewUpdate) {
    const composing = u.view.composing || u.view.compositionStarted;
    if (composing && u.docChanged) {
      // Never replace ranges inside an active IME composition: just map.
      this.decorations = this.decorations.map(u.changes);
      this.atomic = this.atomic.map(u.changes);
      this.stale = true;
      return;
    }
    if (
      this.stale ||
      u.docChanged ||
      u.viewportChanged ||
      syntaxTree(u.state) !== syntaxTree(u.startState) ||
      u.state.field(revealField) !== u.startState.field(revealField, false) ||
      u.state.field(blockField).replaced !== u.startState.field(blockField, false)?.replaced ||
      u.state.facet(liveOptions) !== u.startState.facet(liveOptions)
    ) {
      if (composing) {
        this.stale = true;
        return;
      }
      this.stale = false;
      this.decorations = this.build();
    }
  }

  build(): DecorationSet {
    const state = this.view.state;
    const result = buildInlineDecorations(state, {
      visible: this.view.visibleRanges,
      ranges: state.field(revealField).ranges,
      replaced: state.field(blockField).replaced,
      options: state.facet(liveOptions),
      emoji: emojiTable,
    });
    if (result.wantsEmoji && !emojiTable) {
      loadEmoji().then(() => {
        if (this.view.dom.isConnected) this.view.dispatch({ effects: refreshLive.of(null) });
      });
    }
    this.atomic = Decoration.set(result.atomic, true);
    return Decoration.set(result.decorations, true);
  }
}

const inlinePlugin = ViewPlugin.fromClass(InlinePlugin, {
  decorations: (p) => p.decorations,
  provide: (plugin) =>
    EditorView.atomicRanges.of((view) => view.plugin(plugin)?.atomic ?? (RangeSet.empty as DecorationSet)),
});

/* ------------------------------------------------------------------ */
/* Links                                                               */
/* ------------------------------------------------------------------ */

/** Find the link target at a document position, if any. */
export function linkAt(view: EditorView, pos: number): string | null {
  const state = view.state;
  const tree = syntaxTree(state);
  for (const side of [1, -1] as const) {
    for (let node: SyntaxNode | null = tree.resolveInner(pos, side); node; node = node.parent) {
      const href = hrefOf(view, node);
      if (href) return href;
      if (node.name === "Paragraph" || node.name === "Document") break;
    }
  }
  return null;
}

function hrefOf(view: EditorView, node: SyntaxNode): string | null {
  const doc = view.state.doc;
  const text = (n: SyntaxNode) => doc.sliceString(n.from, n.to);
  switch (node.name) {
    case "URL": {
      const parent = node.parent?.name;
      if (parent === "Image") return null;
      const url = text(node).replace(/^<|>$/g, "");
      return /^www\./i.test(url) ? `https://${url}` : url;
    }
    case "Autolink":
    case "Link": {
      const url = node.getChild("URL");
      if (url) return hrefOf(view, url);
      if (node.name === "Autolink") return null;
      const marks = node.getChildren("LinkMark");
      const label = node.getChild("LinkLabel");
      const key = label ? text(label) : marks.length >= 2 ? doc.sliceString(marks[0].to, marks[1].from) : "";
      return key ? referenceTarget(view, normalizeLabel(key)) : null;
    }
    default:
      return null;
  }
}

function referenceTarget(view: EditorView, label: string): string | null {
  let found: string | null = null;
  const doc = view.state.doc;
  syntaxTree(view.state).iterate({
    enter(n) {
      if (found) return false;
      if (n.name === "LinkReference") {
        const l = n.node.getChild("LinkLabel");
        const url = n.node.getChild("URL");
        if (l && url && normalizeLabel(doc.sliceString(l.from, l.to)) === label)
          found = doc.sliceString(url.from, url.to).replace(/^<|>$/g, "");
        return false;
      }
      return n.name === "Document" || n.name === "Blockquote" || n.name.endsWith("List") || n.name === "ListItem"
        ? undefined
        : false;
    },
  });
  return found;
}

/* ------------------------------------------------------------------ */
/* Pointer, modifier keys, focus, theme                                */
/* ------------------------------------------------------------------ */

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

function modPressed(e: MouseEvent | KeyboardEvent): boolean {
  return isMac ? e.metaKey : e.ctrlKey;
}

class PointerPlugin {
  private observer: MutationObserver | null = null;
  private onUp = () => {
    if (this.view.state.field(revealField).pointerDown) this.view.dispatch({ effects: setPointerDown.of(false) });
  };
  private onKey = (e: KeyboardEvent) => {
    this.view.dom.classList.toggle("cm-lp-mod", modPressed(e));
  };
  private onBlur = () => {
    this.view.dom.classList.remove("cm-lp-mod");
    this.onUp();
  };

  constructor(readonly view: EditorView) {
    const win = view.dom.ownerDocument.defaultView ?? window;
    win.addEventListener("mouseup", this.onUp, true);
    win.addEventListener("dragend", this.onUp, true);
    win.addEventListener("keydown", this.onKey, true);
    win.addEventListener("keyup", this.onKey, true);
    win.addEventListener("blur", this.onBlur);
    if (typeof MutationObserver !== "undefined") {
      this.observer = new MutationObserver(() => {
        if (view.dom.isConnected) view.dispatch({ effects: refreshLive.of(null) });
      });
      this.observer.observe(view.dom.ownerDocument.documentElement, {
        attributes: true,
        attributeFilter: ["data-theme"],
      });
    }
    if (view.hasFocus) queueMicrotask(() => view.dispatch({ effects: setFocused.of(true) }));
  }

  private syncing = false;

  update(u: ViewUpdate) {
    // Safety net: focus can change without a focus event (programmatic focus
    // while the window is in the background). Keep the reveal state in sync.
    if (u.view.hasFocus !== u.state.field(revealField).focused && !this.syncing) {
      this.syncing = true;
      queueMicrotask(() => {
        this.syncing = false;
        const focused = this.view.hasFocus;
        if (this.view.dom.isConnected && focused !== this.view.state.field(revealField).focused)
          this.view.dispatch({ effects: setFocused.of(focused) });
      });
    }
  }

  destroy() {
    const win = this.view.dom.ownerDocument.defaultView ?? window;
    win.removeEventListener("mouseup", this.onUp, true);
    win.removeEventListener("dragend", this.onUp, true);
    win.removeEventListener("keydown", this.onKey, true);
    win.removeEventListener("keyup", this.onKey, true);
    win.removeEventListener("blur", this.onBlur);
    this.observer?.disconnect();
  }
}

const pointerPlugin = ViewPlugin.fromClass(PointerPlugin);

const domHandlers = EditorView.domEventHandlers({
  mousedown(e, view) {
    if (e.button !== 0) return false;
    if (modPressed(e) && !e.shiftKey && !e.altKey) {
      const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
      if (pos != null) {
        const href = linkAt(view, pos);
        if (href) {
          e.preventDefault();
          view.state.facet(liveOptions).openLink(href);
          return true;
        }
      }
    }
    if (!view.state.field(revealField).pointerDown) view.dispatch({ effects: setPointerDown.of(true) });
    return false;
  },
});

export const viewExtensions: Extension = [
  inlinePlugin,
  pointerPlugin,
  domHandlers,
  EditorView.focusChangeEffect.of((_state, focusing) => setFocused.of(focusing)),
  EditorView.editorAttributes.of({ class: "cm-lp-root" }),
];
