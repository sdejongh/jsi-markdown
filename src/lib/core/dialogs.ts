/**
 * UI-agnostic access to modal dialogs and toasts.
 *
 * Core logic calls `ask()` / `promptText()` / `notify()`; the UI layer provides
 * the implementation by calling `registerDialogHost()` once at startup.
 */
import type { TextDiff } from "./text-diff";

export interface AskButton {
  /** Value resolved when this button is chosen. */
  id: string;
  /** Already translated label. */
  label: string;
  kind?: "primary" | "danger" | "default";
}

/** "Show changes" toggle of a question: the dialog stays open and shows a diff. */
export interface AskChanges {
  /** Already translated labels. */
  showLabel: string;
  hideLabel: string;
  /** Shown when the diff is empty. */
  emptyLabel: string;
  /** Shown when the diff was cut short. */
  truncatedLabel: string;
  /** Called the first time the changes are shown. */
  load: () => Promise<TextDiff>;
}

export interface AskOptions {
  title: string;
  message: string;
  detail?: string;
  buttons: AskButton[];
  /** Button id resolved on Escape / backdrop click. Default: `null`. */
  cancelId?: string | null;
  /** Optional checkbox shown above the buttons ("remember my choice"). */
  checkbox?: {
    /** Already translated label. */
    label: string;
    checked?: boolean;
    onchange: (checked: boolean) => void;
  };
  /** Optional diff the user can display before answering. */
  changes?: AskChanges;
}

export interface PromptOptions {
  title: string;
  label?: string;
  value?: string;
  placeholder?: string;
  confirmLabel?: string;
  /** Return an error message to block confirmation, or null when valid. */
  validate?: (value: string) => string | null;
}

export type ToastKind = "info" | "success" | "warning" | "error";

export interface ContextMenuItem {
  /** Already translated label. */
  label: string;
  danger?: boolean;
  disabled?: boolean;
  run: () => unknown;
}

export type ContextMenuEntry = ContextMenuItem | "separator";

export interface DialogHost {
  ask(options: AskOptions): Promise<string | null>;
  promptText(options: PromptOptions): Promise<string | null>;
  notify(kind: ToastKind, message: string, detail?: string): void;
  /** Show a context menu at viewport coordinates. */
  contextMenu?(x: number, y: number, items: ContextMenuEntry[]): void;
}

let host: DialogHost | null = null;

export function registerDialogHost(next: DialogHost): void {
  host = next;
}

/** Show a modal question. Resolves to the chosen button id, or `cancelId`. */
export function ask(options: AskOptions): Promise<string | null> {
  if (host) return host.ask(options);
  // Fallback used before the UI is mounted and in unit tests.
  const ok = typeof window !== "undefined" && typeof window.confirm === "function"
    ? window.confirm(`${options.title}\n\n${options.message}`)
    : false;
  const primary = options.buttons.find((b) => b.kind === "primary") ?? options.buttons[0];
  return Promise.resolve(ok ? (primary?.id ?? null) : (options.cancelId ?? null));
}

export function promptText(options: PromptOptions): Promise<string | null> {
  if (host) return host.promptText(options);
  const value = typeof window !== "undefined" && typeof window.prompt === "function"
    ? window.prompt(options.title, options.value ?? "")
    : null;
  return Promise.resolve(value);
}

export function notify(kind: ToastKind, message: string, detail?: string): void {
  if (host) host.notify(kind, message, detail);
  else console[kind === "error" ? "error" : "log"](`[${kind}] ${message}`, detail ?? "");
}

/** Show a context menu at viewport coordinates. Returns false when no UI can show it. */
export function openContextMenu(x: number, y: number, items: ContextMenuEntry[]): boolean {
  if (!host?.contextMenu || items.length === 0) return false;
  host.contextMenu(x, y, items);
  return true;
}
