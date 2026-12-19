/**
 * Images dragged from the operating system onto the editor.
 *
 * The host reports the drag as window coordinates (see `Platform.onFileDrag`), not as
 * DOM drag events, so the editor draws its own insertion mark and inserts the Markdown
 * image syntax at the drop position, in source and live mode alike.
 */
import { EditorSelection, StateEffect, StateField, type Extension } from "@codemirror/state";
import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { documents } from "../core/documents.svelte";
import type { FileDropTarget } from "../core/file-drop";
import { importDroppedImages, isImagePath } from "../core/image-import";
import { markdownForFile } from "./links";

const setDropPos = StateEffect.define<number | null>();

/** Document position of the insertion mark, or null when nothing is being dropped. */
const dropPos = StateField.define<number | null>({
  create: () => null,
  update(pos, tr) {
    if (pos !== null) pos = tr.changes.mapPos(pos);
    for (const effect of tr.effects) if (effect.is(setDropPos)) pos = effect.value;
    return pos;
  },
});

interface MarkRect {
  left: number;
  top: number;
  height: number;
}

const dropMark = ViewPlugin.fromClass(
  class {
    mark: HTMLElement | null = null;
    readonly request: { read: () => MarkRect | null; write: (rect: MarkRect | null) => void };

    constructor(readonly view: EditorView) {
      this.request = { read: () => this.read(), write: (rect) => this.write(rect) };
    }

    update(update: ViewUpdate) {
      const pos = update.state.field(dropPos);
      if (pos === null) {
        this.mark?.remove();
        this.mark = null;
        return;
      }
      if (!this.mark) {
        this.mark = this.view.scrollDOM.appendChild(document.createElement("div"));
        this.mark.className = "cm-dropCursor";
      }
      if (update.startState.field(dropPos) !== pos || update.docChanged || update.geometryChanged) {
        this.view.requestMeasure(this.request);
      }
    }

    read(): MarkRect | null {
      const pos = this.view.state.field(dropPos);
      const rect = pos === null ? null : this.view.coordsAtPos(pos);
      if (!rect) return null;
      const scroller = this.view.scrollDOM;
      const outer = scroller.getBoundingClientRect();
      return {
        left: rect.left - outer.left + scroller.scrollLeft * this.view.scaleX,
        top: rect.top - outer.top + scroller.scrollTop * this.view.scaleY,
        height: rect.bottom - rect.top,
      };
    }

    write(rect: MarkRect | null) {
      if (!this.mark) return;
      const { scaleX, scaleY } = this.view;
      this.mark.style.left = rect ? `${rect.left / scaleX}px` : "-100000px";
      this.mark.style.top = rect ? `${rect.top / scaleY}px` : "0";
      this.mark.style.height = rect ? `${rect.height / scaleY}px` : "0";
    }

    destroy() {
      this.mark?.remove();
    }
  },
);

/** State and drawing of the insertion mark shown while files hover the editor. */
export const imageDropMark: Extension = [dropPos, dropMark];

/** Never insert in the middle of a range the editor treats as one unit (a rendered live widget). */
function outsideAtomicRanges(view: EditorView, pos: number): number {
  for (const source of view.state.facet(EditorView.atomicRanges)) {
    source(view).between(pos, pos, (from, to) => {
      if (from < pos && pos < to) pos = to;
    });
  }
  return pos;
}

function setMark(view: EditorView, pos: number | null): void {
  if (view.state.field(dropPos, false) !== pos) view.dispatch({ effects: setDropPos.of(pos) });
}

async function insertImages(view: EditorView, getView: () => EditorView | null, images: string[]): Promise<void> {
  const doc = documents.active;
  if (!doc) return;
  let linked: string[] | null = null;
  try {
    linked = await importDroppedImages(images, doc.path ?? null);
  } catch (error) {
    console.warn("[editor] image drop failed", error);
  }
  if (getView() !== view) return;
  // The mark follows edits made while the question was open; it is gone if the document changed.
  const pos = view.state.field(dropPos, false) ?? null;
  if (pos === null) return;
  if (!linked || documents.active?.id !== doc.id) {
    setMark(view, null);
    return;
  }
  const text = linked.map((path) => markdownForFile(path, doc.path ?? null)).join("\n");
  view.dispatch({
    changes: { from: pos, insert: text },
    selection: EditorSelection.cursor(pos + text.length),
    effects: setDropPos.of(null),
    scrollIntoView: true,
    userEvent: "input.drop",
  });
  view.focus();
}

/** The editor as a target for files dropped on the window: it takes the images. */
export function createImageDropTarget(getView: () => EditorView | null): FileDropTarget {
  const hit = (x: number, y: number): { view: EditorView; pos: number } | null => {
    const view = getView();
    if (!view || view.state.readOnly || !documents.active) return null;
    // Anything drawn above the editor (dialog, menu, palette) or a hidden editor is not a hit.
    const element = document.elementFromPoint(x, y);
    if (!element || !view.scrollDOM.contains(element)) return null;
    return { view, pos: outsideAtomicRanges(view, view.posAtCoords({ x, y }, false)) };
  };
  const clear = () => {
    const view = getView();
    if (view) setMark(view, null);
  };
  return {
    over(paths, x, y) {
      // An empty list means the host cannot tell yet what is being dragged.
      const at = paths.length === 0 || paths.some(isImagePath) ? hit(x, y) : null;
      if (!at) {
        clear();
        return false;
      }
      setMark(at.view, at.pos);
      return true;
    },
    leave: clear,
    async drop(paths, x, y) {
      const images = paths.filter(isImagePath);
      const at = images.length > 0 ? hit(x, y) : null;
      if (!at) {
        clear();
        return paths;
      }
      setMark(at.view, at.pos);
      // Insert before the other files are opened: opening one switches documents.
      await insertImages(at.view, getView, images);
      return paths.filter((path) => !isImagePath(path));
    },
  };
}
