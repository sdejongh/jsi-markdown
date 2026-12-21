/**
 * Ephemeral UI state (not persisted). Persisted layout state lives in
 * `settings.value.layout`.
 */
import type { CursorInfo } from "./types";

export type ModalId = "settings" | "commandPalette" | "quickOpen" | "export" | "about";

/**
 * Outline fold state of one document. A heading is collapsed iff
 * `collapsedByDefault !== toggled.includes(id)`, so "collapse/expand all" need
 * not know the headings.
 */
export interface OutlineFoldState {
  collapsedByDefault: boolean;
  /** Heading ids whose state differs from `collapsedByDefault`. */
  toggled: string[];
}

export function isFoldCollapsed(state: OutlineFoldState | undefined, headingId: string): boolean {
  return (state?.collapsedByDefault ?? false) !== (state?.toggled.includes(headingId) ?? false);
}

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

  /** Outline fold state per document id (ephemeral), keyed by heading id. */
  outlineFold = $state<Record<string, OutlineFoldState>>({});

  isOutlineCollapsed(docId: string, headingId: string): boolean {
    return isFoldCollapsed(this.outlineFold[docId], headingId);
  }

  toggleOutlineHeading(docId: string, headingId: string): void {
    const state = this.outlineFold[docId] ?? { collapsedByDefault: false, toggled: [] };
    const toggled = state.toggled.includes(headingId) ? state.toggled.filter((id) => id !== headingId) : [...state.toggled, headingId];
    this.outlineFold = { ...this.outlineFold, [docId]: { collapsedByDefault: state.collapsedByDefault, toggled } };
  }

  setOutlineCollapsed(docId: string, collapsed: boolean): void {
    this.outlineFold = { ...this.outlineFold, [docId]: { collapsedByDefault: collapsed, toggled: [] } };
  }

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
