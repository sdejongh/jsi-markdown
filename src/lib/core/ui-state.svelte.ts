/**
 * Ephemeral UI state (not persisted). Persisted layout state lives in
 * `settings.value.layout`.
 */
import type { CursorInfo } from "./types";

export type ModalId = "settings" | "commandPalette" | "quickOpen" | "export" | "about";

class UiState {
  /** The modal currently shown, if any. Only one modal is open at a time. */
  modal = $state<ModalId | null>(null);
  /** Optional argument for the modal (e.g. the settings section to show: "keybindings", "mcp"...). */
  modalArg = $state<string | null>(null);
  /** Distraction-free mode: hides sidebar, tabs and status bar. */
  zen = $state(false);
  /** Cursor position of the active editor, maintained by the editor module. */
  cursor = $state<CursorInfo | null>(null);
  /** The effective UI colour scheme after resolving `system`. */
  resolvedTheme = $state<"light" | "dark">("light");

  openModal(id: ModalId, arg: string | null = null): void {
    this.modal = id;
    this.modalArg = arg;
  }

  closeModal(): void {
    this.modal = null;
    this.modalArg = null;
  }
}

export const uiState = new UiState();
