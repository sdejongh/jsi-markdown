/**
 * Key bindings. CONTRACT - keep these exports and signatures.
 *
 * Every binding maps a KEY SEQUENCE to a COMMAND ID of the command registry.
 *
 * Key sequence format (normalised, lower-case):
 *   - one or more chords separated by a single space: "mod+k mod+s"
 *   - a chord is modifiers + key, modifiers always in this order:
 *     ctrl, alt, shift, meta - or `mod` (Cmd on macOS, Ctrl elsewhere), which
 *     comes first: "mod+alt+shift+x"
 *   - key names: a-z, 0-9, f1-f24, enter, escape, tab, space, backspace,
 *     delete, insert, up, down, left, right, home, end, pageup, pagedown,
 *     plus (the "+" key), punctuation as typed without shift (, . / \ [ ] - = ` ; ')
 *     and any other single character a keyboard layout produces (e.g. "ù", "<")
 *   Examples: "mod+s", "mod+shift+p", "alt+up", "ctrl+x ctrl+s", "f11"
 *   See `keys.ts` for how keyboard events map to chords on non-US layouts.
 *
 * The effective bindings are: the preset selected in
 * `settings.value.keybindings.preset`, with `settings.value.keybindings.overrides`
 * applied on top (command id -> key sequences replacing the preset defaults;
 * an empty list unbinds the command).
 *
 * See `resolver.ts` for the resolution rules (focus scopes, text fields,
 * modals, pending sequences, prefixes that are also bindings).
 */
import type { Extension } from "@codemirror/state";
import { executeCommandSync, getCommand } from "../core/commands.svelte";
import { editorBridge } from "../core/editor-bridge";
import { settings } from "../core/settings.svelte";
import type { KeymapPreset } from "../core/types";
import { uiState } from "../core/ui-state.svelte";
import { t } from "../i18n/index.svelte";
import { editorKeymapExtension as sharedEditorExtension, modalHooks, syncEditorKeymaps } from "./editor.svelte";
import { currentPlatform, formatSequence, identifyEvent, normalizeKey, toPhysical, toStored } from "./keys";
import { KeyResolver, type FocusContext } from "./resolver";
import { effectiveBindings, normalizeKeys, status, type ResolvedBinding } from "./state.svelte";

export type { ResolvedBinding } from "./state.svelte";
export { setPlatformOverride, currentPlatform, normalizeKey, type Platform } from "./keys";
export { whenEditorKeymapReady } from "./editor.svelte";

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

// --- Focus context --------------------------------------------------------------------

const TEXT_INPUT_TYPES = new Set(["", "text", "search", "url", "email", "password", "number", "tel", "date", "time", "datetime-local", "month", "week"]);
const MODAL_ROLES = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [aria-modal="true"]';

function isTextField(element: Element): boolean {
  if (element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) return true;
  if (element instanceof HTMLInputElement) return TEXT_INPUT_TYPES.has(element.type.toLowerCase());
  return element instanceof HTMLElement && element.isContentEditable;
}

/** Where the keyboard focus is, for the scope rules of the resolver. */
export function focusContext(event: KeyboardEvent): FocusContext {
  const target =
    event.target instanceof Element ? event.target : typeof document !== "undefined" ? document.activeElement : null;
  const editor = !!editorBridge()?.hasFocus() || !!target?.closest(".cm-content");
  const inEditor = !!target?.closest(".cm-editor");
  const editorPanel = !editor && inEditor;
  const textField = !editor && !editorPanel && !!target && isTextField(target);
  const modal = uiState.modal !== null || !!target?.closest(MODAL_ROLES);
  return { editor: editor && !modal, editorPanel, textField, modal };
}

// --- Resolver -----------------------------------------------------------------------------

const resolver = new KeyResolver({
  platform: currentPlatform,
  bindings: () => effectiveBindings().compiled,
  scopeOf: (id) => {
    const command = getCommand(id);
    return command ? (command.scope ?? "global") : undefined;
  },
  execute: (id) => executeCommandSync(id),
  context: focusContext,
  hooks: modalHooks,
  onPending: (sequence) => (status.pending = sequence),
});

let installed = 0;

/**
 * Install the global key handler that resolves key events (including
 * multi-chord sequences) to commands. Reacts to settings changes.
 * Returns a dispose function.
 */
export function initKeymaps(): () => void {
  if (typeof window === "undefined") return () => {};
  if (installed++ === 0) window.addEventListener("keydown", resolver.handleEvent, true);
  syncEditorKeymaps();
  if (import.meta.env.DEV) {
    (window as unknown as Record<string, unknown>).__jsiKeymaps = { settings, getBindings, pendingSequence, modalStatus, formatKey };
  }
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    if (--installed === 0) {
      window.removeEventListener("keydown", resolver.handleEvent, true);
      resolver.cancel();
    }
  };
}

/**
 * CodeMirror extension providing the editor-side behaviour of the current
 * preset (Vim/Emacs modes, preset specific editing keys). It reconfigures
 * itself when `settings.value.keybindings` changes.
 */
export function editorKeymapExtension(): Extension {
  return sharedEditorExtension(currentPlatform);
}

// --- Bindings -------------------------------------------------------------------------------

/** Effective bindings (preset + user overrides). Reactive on settings. */
export function getBindings(): ResolvedBinding[] {
  return effectiveBindings().list;
}

const NONE: ResolvedBinding[] = [];

/** Effective key sequences bound to a command (first one is the primary). Reactive. */
export function getBindingsFor(commandId: string): ResolvedBinding[] {
  return effectiveBindings().byCommand.get(commandId) ?? NONE;
}

/** Preset default key sequences of a command, ignoring user overrides. */
export function getDefaultKeys(commandId: string): string[] {
  return normalizeKeys(effectiveBindings().defaults.get(commandId));
}

/** Human readable, platform aware label of a key sequence, e.g. "Ctrl+Shift+P" or "⇧⌘P". */
export function formatKey(key: string): string {
  return formatSequence(key, currentPlatform(), (name) => {
    const id = `keymaps.key.${name}`;
    const text = t(id);
    return text === id ? undefined : text;
  });
}

/**
 * Normalised chord for a keyboard event (used by the shortcut recorder), or
 * null when the event is only a modifier key press. AltGr typing and IME
 * composition also give null: they are text input, not shortcuts.
 */
export function chordFromEvent(event: KeyboardEvent): string | null {
  const platform = currentPlatform();
  const identified = identifyEvent(event, platform);
  return identified.kind === "chord" ? toStored(identified.chord, platform) : null;
}

/** Replace the key sequences of a command (empty array = unbind). */
export function setUserKeys(commandId: string, keys: string[]): void {
  settings.value.keybindings.overrides[commandId] = normalizeKeys(keys);
}

/** Remove the user override of a command, restoring the preset default. */
export function resetUserKeys(commandId: string): void {
  delete settings.value.keybindings.overrides[commandId];
}

/** Remove all user overrides. */
export function resetAllUserKeys(): void {
  settings.value.keybindings.overrides = {};
}

/** Commands currently bound to exactly this key sequence (to show conflicts). */
export function findConflicts(key: string, exceptCommandId?: string): string[] {
  const normalised = normalizeKey(key);
  if (!normalised) return [];
  const platform = currentPlatform();
  const physical = toPhysical(normalised, platform);
  const candidates = physical ? (effectiveBindings().compiled.exact.get(physical) ?? []) : [];
  return [...new Set(candidates.map((c) => c.command))].filter((id) => id !== exceptCommandId);
}

/**
 * Chords typed so far of an unfinished multi-chord sequence (e.g. "mod+k"),
 * or null. Reactive: the status bar shows it while waiting for the next chord.
 */
export function pendingSequence(): string | null {
  return status.pending;
}

/**
 * Status text of a modal preset for the status bar (e.g. "NORMAL", "INSERT",
 * "VISUAL" for Vim, "MARK" for an active Emacs mark), or null for non-modal
 * presets. Reactive (also on the UI language).
 */
export function modalStatus(): string | null {
  const preset = settings.value.keybindings.preset;
  const mode = status.modal;
  if (!mode || (preset !== "vim" && preset !== "emacs")) return null;
  if (preset === "emacs" && mode !== "mark") return null;
  if (preset === "vim" && mode === "mark") return null;
  return t(`keymaps.mode.${mode}`);
}

/**
 * Temporarily stop resolving key events to commands (used by the shortcut
 * recorder while it captures keys). Returns a function that resumes.
 */
export function suspendKeymaps(): () => void {
  return resolver.suspend();
}
