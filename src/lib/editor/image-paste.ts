/**
 * Images pasted from the clipboard (a screenshot, "Copy image" in a browser): they are
 * saved next to the document and referenced with the Markdown image syntax.
 * Image paths pasted as text are handled by `links.ts`.
 */
import { EditorSelection } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { documents } from "../core/documents.svelte";
import { importPastedImages, isPasteableImageType } from "../core/image-import";
import { markdownForFile } from "./links";

/** What of a `DataTransfer` the decision needs. */
export interface ClipboardLike {
  getData(format: string): string;
  files?: ArrayLike<File> | null;
  items?: ArrayLike<{ kind: string; type: string; getAsFile(): File | null }> | null;
}

/**
 * The images to import for a paste, or an empty list when the paste is not an image
 * paste: text on the clipboard always wins (office suites add a picture of the cells).
 */
export function pastedImageFiles(data: ClipboardLike | null | undefined): File[] {
  if (!data || data.getData("text/plain").trim()) return [];
  let files = Array.from(data.files ?? []);
  if (files.length === 0) {
    files = Array.from(data.items ?? [])
      .filter((item) => item.kind === "file")
      .map((item) => item.getAsFile())
      .filter((file): file is File => file !== null);
  }
  return files.filter((file) => isPasteableImageType(file.type));
}

async function insertPasted(view: EditorView, files: File[]): Promise<void> {
  const doc = documents.active;
  if (!doc) return;
  let paths: string[] | null = null;
  try {
    paths = await importPastedImages(files, doc.id);
  } catch (error) {
    console.warn("[editor] image paste failed", error);
  }
  // Nothing to insert, the view is gone, or another document is showing.
  if (!paths || !view.dom.isConnected || documents.active?.id !== doc.id) return;
  const text = paths.map((path) => markdownForFile(path, documents.byId(doc.id)?.path ?? null)).join("\n");
  const { from, to } = view.state.selection.main;
  view.dispatch({
    changes: { from, to, insert: text },
    selection: EditorSelection.cursor(from + text.length),
    scrollIntoView: true,
    userEvent: "input.paste",
  });
}

export const imagePaste = EditorView.domEventHandlers({
  paste(event, view) {
    if (view.state.readOnly) return false;
    const files = pastedImageFiles(event.clipboardData);
    if (files.length === 0) return false;
    // The clipboard is unreadable after the first await: everything needed is taken now.
    event.preventDefault();
    void insertPasted(view, files);
    return true;
  },
});
