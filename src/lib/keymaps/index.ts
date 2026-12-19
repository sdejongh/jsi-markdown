/**
 * Key bindings. CONTRACT - keep these exports and signatures.
 *
 * Every binding maps a KEY SEQUENCE to a COMMAND ID of the command registry.
 *
 * Key sequence format (normalised, lower-case):
 *   - one or more chords separated by a single space: "mod+k mod+s"
 *   - a chord is modifiers + key, modifiers always in this order:
 *     ctrl, alt, shift, meta - or `mod` (Cmd on macOS, Ctrl elsewhere)
 *   - key names: a-z, 0-9, f1-f12, enter, escape, tab, space, backspace,
 *     delete, insert, up, down, left, right, home, end, pageup, pagedown,
 *     and punctuation as typed without shift (, . / \ [ ] - = ` ; ')
 *   Examples: "mod+s", "mod+shift+p", "alt+up", "ctrl+x ctrl+s", "f11"
 *
 * The effective bindings are: the preset selected in
 * `settings.value.keybindings.preset`, with `settings.value.keybindings.overrides`
 * applied on top (command id -> key sequences replacing the preset defaults;
 * an empty list unbinds the command).
 */
import type { Extension } from "@codemirror/state";
import type { KeymapPreset } from "../core/types";

export interface ResolvedBinding {
  command: string;
  /** Normalised key sequence. */
  key: string;
  source: "preset" | "user";
}

export interface PresetInfo {
  id: KeymapPreset;
  /** Display name, e.g. "VS Code". */
  name: string;
  /** True for modal/stateful presets handled by a CodeMirror extension (Vim, Emacs). */
  modal: boolean;
}

export const presets: PresetInfo[] = [
  { id: "vscode", name: "VS Code", modal: false },
  { id: "sublime", name: "Sublime Text", modal: false },
  { id: "jetbrains", name: "JetBrains", modal: false },
  { id: "emacs", name: "Emacs", modal: true },
  { id: "vim", name: "Vim", modal: true },
];

/**
 * Install the global key handler that resolves key events (including
 * multi-chord sequences) to commands. Reacts to settings changes.
 * Returns a dispose function.
 */
export function initKeymaps(): () => void {
  return () => {};
}

/**
 * CodeMirror extension providing the editor-side behaviour of the current
 * preset (Vim/Emacs modes, preset specific editing keys). It reconfigures
 * itself when `settings.value.keybindings` changes.
 */
export function editorKeymapExtension(): Extension {
  return [];
}

/** Effective bindings (preset + user overrides). Reactive on settings. */
export function getBindings(): ResolvedBinding[] {
  return [];
}

/** Effective key sequences bound to a command (first one is the primary). Reactive. */
export function getBindingsFor(_commandId: string): ResolvedBinding[] {
  return [];
}

/** Preset default key sequences of a command, ignoring user overrides. */
export function getDefaultKeys(_commandId: string): string[] {
  return [];
}

/** Human readable, platform aware label of a key sequence, e.g. "Ctrl+Shift+P" or "⇧⌘P". */
export function formatKey(key: string): string {
  return key;
}

/**
 * Normalised chord for a keyboard event (used by the shortcut recorder), or
 * null when the event is only a modifier key press.
 */
export function chordFromEvent(_event: KeyboardEvent): string | null {
  return null;
}

/** Replace the key sequences of a command (empty array = unbind). */
export function setUserKeys(_commandId: string, _keys: string[]): void {}

/** Remove the user override of a command, restoring the preset default. */
export function resetUserKeys(_commandId: string): void {}

/** Remove all user overrides. */
export function resetAllUserKeys(): void {}

/** Commands currently bound to exactly this key sequence (to show conflicts). */
export function findConflicts(_key: string, _exceptCommandId?: string): string[] {
  return [];
}

/**
 * Chords typed so far of an unfinished multi-chord sequence (e.g. "mod+k"),
 * or null. Reactive: the status bar shows it while waiting for the next chord.
 */
export function pendingSequence(): string | null {
  return null;
}

/**
 * Status text of a modal preset for the status bar (e.g. "NORMAL", "INSERT",
 * "VISUAL" for Vim), or null for non-modal presets. Reactive.
 */
export function modalStatus(): string | null {
  return null;
}

/**
 * Temporarily stop resolving key events to commands (used by the shortcut
 * recorder while it captures keys). Returns a function that resumes.
 */
export function suspendKeymaps(): () => void {
  return () => {};
}
