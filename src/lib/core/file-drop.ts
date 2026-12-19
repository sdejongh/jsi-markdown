/**
 * Routing of files dragged from the operating system onto the window.
 *
 * A drop target (the editor) may claim some of the dropped files, images to insert
 * for instance. Whatever it leaves is opened like files handed to the app.
 */
import type { FileDragEvent } from "./types";

export interface FileDropTarget {
  /** Files hover at (x, y). Returns true when the target would take a drop there. */
  over(paths: string[], x: number, y: number): boolean;
  /** The drag left the window or was cancelled. */
  leave(): void;
  /**
   * Files dropped at (x, y). Resolves, once the target is done with its share, to the
   * paths it did not take: they are opened afterwards, which may switch documents.
   */
  drop(paths: string[], x: number, y: number): Promise<string[]>;
}

let target: FileDropTarget | null = null;

/** Register the drop target. Returns a function that unregisters it. */
export function registerFileDropTarget(next: FileDropTarget): () => void {
  target = next;
  return () => {
    if (target === next) target = null;
  };
}

/** Handle one platform drag event; `open` receives the files nobody claimed. */
export function dispatchFileDrag(event: FileDragEvent, open: (paths: string[]) => void): void {
  if (event.type === "leave") {
    target?.leave();
    return;
  }
  if (event.type === "over") {
    target?.over(event.paths, event.x, event.y);
    return;
  }
  const dropped = target ? target.drop(event.paths, event.x, event.y) : Promise.resolve(event.paths);
  void dropped.then((rest) => {
    if (rest.length > 0) open(rest);
  });
}
