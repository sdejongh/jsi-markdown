/**
 * Implementation of the core `DialogHost` (ask / promptText / notify).
 *
 * Registered at module load (this file is imported by `App.svelte`, which is
 * imported by `main.ts` before `bootstrap()` runs), so dialogs and toasts
 * raised during startup are queued and shown as soon as the UI mounts.
 */
import { registerDialogHost, type AskOptions, type PromptOptions, type ToastKind } from "../core/dialogs";
import { menuStore } from "./menu.svelte";

export interface ToastAction {
  label: string;
  run: () => unknown;
}

export interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
  detail?: string;
  action?: ToastAction;
  /** ms before auto-dismiss; 0 = sticky. */
  timeout: number;
}

export interface ToastOptions {
  detail?: string;
  action?: ToastAction;
  /** Override the default lifetime (ms, 0 = sticky). */
  timeout?: number;
}

export type PendingDialog =
  | { id: number; type: "ask"; options: AskOptions; resolve: (value: string | null) => void }
  | { id: number; type: "prompt"; options: PromptOptions; resolve: (value: string | null) => void };

const MAX_TOASTS = 5;

export function defaultToastTimeout(kind: ToastKind, hasAction: boolean): number {
  if (kind === "error") return 0;
  if (hasAction) return 8000;
  return kind === "warning" ? 7000 : 4500;
}

class DialogStore {
  /** Dialogs are queued: only the first one is shown. */
  queue = $state<PendingDialog[]>([]);
  toasts = $state<Toast[]>([]);
  #counter = 0;

  get current(): PendingDialog | null {
    return this.queue[0] ?? null;
  }

  ask(options: AskOptions): Promise<string | null> {
    return new Promise((resolve) => {
      this.queue.push({ id: ++this.#counter, type: "ask", options, resolve });
    });
  }

  promptText(options: PromptOptions): Promise<string | null> {
    return new Promise((resolve) => {
      this.queue.push({ id: ++this.#counter, type: "prompt", options, resolve });
    });
  }

  /** Resolve the current dialog and show the next queued one. */
  settle(id: number, value: string | null): void {
    const index = this.queue.findIndex((dialog) => dialog.id === id);
    if (index < 0) return;
    const [dialog] = this.queue.splice(index, 1);
    dialog.resolve(value);
  }

  toast(kind: ToastKind, message: string, options: ToastOptions = {}): number {
    const id = ++this.#counter;
    const timeout = options.timeout ?? defaultToastTimeout(kind, !!options.action);
    // Collapse exact duplicates (e.g. the same error raised twice in a row).
    const duplicate = this.toasts.find((toast) => toast.kind === kind && toast.message === message);
    if (duplicate) this.dismiss(duplicate.id);
    this.toasts.push({ id, kind, message, detail: options.detail, action: options.action, timeout });
    while (this.toasts.length > MAX_TOASTS) {
      // Drop the oldest non-error toast first.
      const index = this.toasts.findIndex((toast) => toast.kind !== "error");
      this.toasts.splice(index < 0 ? 0 : index, 1);
    }
    return id;
  }

  dismiss(id: number): void {
    const index = this.toasts.findIndex((toast) => toast.id === id);
    if (index >= 0) this.toasts.splice(index, 1);
  }
}

export const dialogStore = new DialogStore();

/** Toast with an optional action button (richer than the core `notify`). */
export function toast(kind: ToastKind, message: string, options?: ToastOptions): number {
  return dialogStore.toast(kind, message, options);
}

registerDialogHost({
  ask: (options) => dialogStore.ask(options),
  promptText: (options) => dialogStore.promptText(options),
  notify: (kind, message, detail) => void dialogStore.toast(kind, message, { detail }),
  contextMenu: (x, y, items) =>
    menuStore.open({ x, y, items: items.map((item) => (item === "separator" ? { kind: "separator" } : item)) }),
});
