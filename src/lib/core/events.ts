/** A tiny typed event bus for cross-module notifications that are not state. */

export interface AppEvents {
  /**
   * The editor scrolled. `line` is the fractional 0-based source line at the
   * top of the viewport. Emitted only for user-driven scrolling.
   */
  "editor:scroll": { docId: string; line: number };
  /** The preview scrolled; `line` is the fractional 0-based source line at its top. */
  "preview:scroll": { docId: string; line: number };
  /**
   * Bring a 0-based source line to the top of the preview. An explicit jump (outline
   * panel, search result, MCP `go_to_line`), not scroll sync: it only applies when the
   * preview is the sole view of the document (reading mode), where moving the hidden
   * editor shows nothing. Emit it once the document is the active one.
   */
  "preview:reveal": { docId: string; line: number };
  /** A document was written to disk. */
  "document:saved": { docId: string; path: string };
  /** A document was opened or created. */
  "document:opened": { docId: string };
  /** A document was closed. */
  "document:closed": { docId: string };
}

type Handler<T> = (payload: T) => void;

const handlers = new Map<keyof AppEvents, Set<Handler<any>>>();

export function on<K extends keyof AppEvents>(type: K, handler: Handler<AppEvents[K]>): () => void {
  let set = handlers.get(type);
  if (!set) handlers.set(type, (set = new Set()));
  set.add(handler);
  return () => set.delete(handler);
}

export function emit<K extends keyof AppEvents>(type: K, payload: AppEvents[K]): void {
  const set = handlers.get(type);
  if (!set) return;
  for (const handler of [...set]) {
    try {
      handler(payload);
    } catch (error) {
      console.error(`[events] handler for "${type}" failed`, error);
    }
  }
}
