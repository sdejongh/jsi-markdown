/**
 * The key sequence resolver: turns keydown events into command executions.
 * Framework free, all dependencies injected (unit tested with fakes in
 * `resolver.test.ts`; wired to the real registry in `index.ts`).
 *
 * Rules:
 * - A chord that only completes a single-chord binding runs the candidates in
 *   order; the event is consumed (preventDefault + stopPropagation) only when
 *   one of them reports it handled the key, otherwise it continues to
 *   CodeMirror / the browser.
 * - A chord that starts a longer sequence is consumed and becomes the pending
 *   prefix (`pendingSequence()`), until the next chord, Escape (or the preset's
 *   cancel chord, C-g for Emacs) or a timeout.
 * - Once a prefix is pending, the next chord is always consumed: a completed
 *   sequence runs its command, an unknown continuation is swallowed (as in
 *   VS Code) unless the modal editor extension takes the chords back (Emacs
 *   C-x sequences that only the Emacs extension knows, such as C-x C-x).
 * - A prefix that is also a complete binding (only possible with user
 *   overrides; the presets avoid it): the sequence wins while it is pending;
 *   the shorter binding runs if the next chord does not continue any sequence
 *   (that chord is then processed on its own) or after a short timeout.
 * - Several commands may share a sequence: user overrides first, then
 *   editor-scoped commands while the editor has focus, then the others.
 */
import { identifyEvent, toStored, type Platform } from "./keys";

export type CommandScope = "global" | "editor";

export interface Candidate {
  command: string;
  /** Stored form of the sequence. */
  key: string;
  source: "preset" | "user";
}

/** Effective bindings, indexed for matching (physical form). */
export interface CompiledBindings {
  /** Full physical sequence -> candidates, in priority order. */
  exact: Map<string, Candidate[]>;
  /** Every proper prefix of a bound sequence (physical form). */
  prefixes: Set<string>;
}

export interface FocusContext {
  /** The editor's content has focus. */
  editor: boolean;
  /** Focus is inside the editor but not in its content (search panel, Vim command line...). */
  editorPanel: boolean;
  /** Focus is in a text field outside the editor. */
  textField: boolean;
  /** A modal is open, or focus is in a dialog/menu/listbox. */
  modal: boolean;
}

/** Behaviour contributed by a modal editor extension (Vim, Emacs). */
export interface ModalHooks {
  /** True when the editor extension must receive this physical chord (editor focused, no prefix pending). */
  yieldChord?(chord: string): boolean;
  /** Give unmatched chords (prefix included) back to the editor extension. True when it handled them. */
  replay?(events: KeyboardEvent[]): boolean;
  /** Extra physical chords cancelling a pending sequence (e.g. "ctrl+g"). */
  cancelChords?: string[];
}

export interface ResolverDeps {
  platform(): Platform;
  bindings(): CompiledBindings;
  /** Scope of a registered command, undefined when it is not registered. */
  scopeOf(command: string): CommandScope | undefined;
  /** Run a command; true when it handled the key. */
  execute(command: string): boolean;
  context(event: KeyboardEvent): FocusContext;
  hooks(): ModalHooks | null;
  /** Called with the stored-form chords typed so far, or null. */
  onPending(sequence: string | null): void;
  /** Timer functions (injectable for tests). */
  setTimeout?: (fn: () => void, ms: number) => unknown;
  clearTimeout?: (handle: unknown) => void;
}

/** Commands allowed while focus is in an editor panel (the search panel). */
const PANEL_COMMANDS = new Set(["edit.findNext", "edit.findPrevious", "edit.selectAllOccurrences", "edit.find", "edit.replace"]);

/** Keys never taken from a text field, a panel or a modal, whatever the modifiers. */
const NATIVE_KEYS = new Set(["up", "down", "left", "right", "home", "end", "backspace", "delete", "enter", "escape", "space", "insert"]);
/** Keys that are native without Ctrl/Meta (Tab moves focus, Page keys scroll). */
const NATIVE_PLAIN_KEYS = new Set(["tab", "pageup", "pagedown"]);
/** Clipboard/undo/select-all: native with Ctrl (Cmd on macOS), Shift or not. */
const NATIVE_MOD_LETTERS = new Set(["a", "c", "v", "x", "z", "y"]);
/** macOS Cocoa text system Ctrl bindings (Emacs-like) available in every text field. */
const MAC_NATIVE_CTRL = new Set(["a", "b", "d", "e", "f", "h", "k", "n", "o", "p", "t", "v", "y"]);

/** Keys a modal (dialog, menu, listbox) handles itself: never consumed while one is open. */
const MODAL_KEYS = new Set(["escape", "tab", "enter", "up", "down", "left", "right"]);

export const PENDING_TIMEOUT_MS = 3000;
export const AMBIGUOUS_TIMEOUT_MS = 800;

function parse(chord: string): { mods: Set<string>; key: string } {
  const parts = chord.split("+");
  const key = parts.pop()!;
  return { mods: new Set(parts), key };
}

/**
 * True when a physical chord may be taken from a text field, an editor panel
 * or a modal: it must be an application chord, not text input or native
 * text editing.
 */
export function isAppChord(chord: string, platform: Platform, modal = false): boolean {
  const { mods, key } = parse(chord);
  if (modal && MODAL_KEYS.has(key)) return false;
  if (NATIVE_KEYS.has(key)) return false;
  const primary = platform === "mac" ? "meta" : "ctrl";
  const commandMod = mods.has("ctrl") || mods.has("meta");
  if (NATIVE_PLAIN_KEYS.has(key) && !commandMod) return false;
  if (/^f\d+$/.test(key)) return true;
  if (mods.has(primary) && !mods.has("alt") && NATIVE_MOD_LETTERS.has(key)) return false;
  if (platform === "mac" && mods.has("ctrl") && !mods.has("meta") && !mods.has("alt") && MAC_NATIVE_CTRL.has(key)) {
    return false;
  }
  if (commandMod) return true;
  // Alt+letter/digit types nothing on Windows/Linux (AltGr is excluded earlier); on macOS Option types characters.
  if (mods.has("alt") && platform !== "mac" && /^[a-z0-9]$/.test(key)) return true;
  return false;
}

export class KeyResolver {
  #deps: ResolverDeps;
  #suspended = 0;
  #pending: string[] = [];
  #pendingEvents: KeyboardEvent[] = [];
  /** Candidates of the pending prefix when it is also a complete binding. */
  #pendingExact: Candidate[] = [];
  #pendingContext: FocusContext | null = null;
  #timer: unknown = null;

  constructor(deps: ResolverDeps) {
    this.#deps = deps;
  }

  get pending(): string[] {
    return [...this.#pending];
  }

  /** Stop resolving until the returned function is called (nested calls are counted). */
  suspend(): () => void {
    this.#suspended++;
    this.cancel();
    let resumed = false;
    return () => {
      if (resumed) return;
      resumed = true;
      this.#suspended--;
    };
  }

  get suspended(): boolean {
    return this.#suspended > 0;
  }

  /** Forget the pending prefix. */
  cancel(): void {
    this.#clearTimer();
    if (!this.#pending.length) return;
    this.#pending = [];
    this.#pendingEvents = [];
    this.#pendingExact = [];
    this.#pendingContext = null;
    this.#deps.onPending(null);
  }

  /** Window capture-phase keydown handler. */
  handleEvent = (event: KeyboardEvent): void => {
    if (this.#suspended || event.defaultPrevented) return;
    const platform = this.#deps.platform();
    const identified = identifyEvent(event, platform);
    if (identified.kind !== "chord") return;
    // An auto-repeated key never continues a sequence (holding Ctrl+K must not type Ctrl+K Ctrl+K).
    if (event.repeat && this.#pending.length) {
      consume(event);
      return;
    }
    let chord = identified.chord;
    if (identified.alternate && !this.#matches(chord) && this.#matches(identified.alternate)) chord = identified.alternate;
    this.#handleChord(chord, event, platform);
  };

  /** True when the chord, typed now, continues or completes a binding. */
  #matches(chord: string): boolean {
    const { exact, prefixes } = this.#deps.bindings();
    const sequence = [...this.#pending, chord].join(" ");
    return exact.has(sequence) || prefixes.has(sequence);
  }

  #handleChord(chord: string, event: KeyboardEvent, platform: Platform): void {
    const ctx = this.#deps.context(event);
    const hooks = ctx.editor ? this.#deps.hooks() : null;
    const { exact, prefixes } = this.#deps.bindings();

    if (this.#pending.length) {
      const cancel = chord === "escape" || (this.#deps.hooks()?.cancelChords ?? []).includes(chord);
      if (cancel) {
        this.cancel();
        if (!(ctx.modal && chord === "escape")) consume(event);
        return;
      }
      const sequence = [...this.#pending, chord].join(" ");
      const pendingCtx = this.#pendingContext ?? ctx;
      if (prefixes.has(sequence)) {
        this.#setPending([...this.#pending, chord], [...this.#pendingEvents, event], this.#eligible(exact.get(sequence), pendingCtx), pendingCtx);
        consume(event);
        return;
      }
      const candidates = this.#eligible(exact.get(sequence), pendingCtx);
      if (candidates.length) {
        this.cancel();
        this.#run(candidates);
        consume(event);
        return;
      }
      // No continuation.
      const shorter = this.#pendingExact;
      const events = [...this.#pendingEvents, event];
      this.cancel();
      if (shorter.length) {
        this.#run(shorter);
        this.#handleChord(chord, event, platform);
        return;
      }
      if (hooks?.replay?.(events)) {
        consume(event);
        return;
      }
      if (!(ctx.modal && MODAL_KEYS.has(parse(chord).key))) consume(event);
      return;
    }

    if (hooks?.yieldChord?.(chord)) return;
    const restricted = ctx.textField || ctx.editorPanel || ctx.modal;
    // In a text field, panel or modal a single chord must be an application chord.
    const candidates = restricted && !isAppChord(chord, platform, ctx.modal) ? [] : this.#eligible(exact.get(chord), ctx);
    if (prefixes.has(chord) && (!restricted || isAppChord(chord, platform, ctx.modal))) {
      this.#setPending([chord], [event], candidates, ctx);
      consume(event);
      return;
    }
    if (candidates.length && this.#run(candidates)) consume(event);
  }

  #setPending(chords: string[], events: KeyboardEvent[], exact: Candidate[], ctx: FocusContext): void {
    this.#clearTimer();
    this.#pending = chords;
    this.#pendingEvents = events;
    this.#pendingExact = exact;
    this.#pendingContext = ctx;
    const platform = this.#deps.platform();
    this.#deps.onPending(chords.map((c) => toStored(c, platform)).join(" "));
    const set = this.#deps.setTimeout ?? ((fn, ms) => setTimeout(fn, ms));
    this.#timer = set(() => {
      this.#timer = null;
      const shorter = this.#pendingExact;
      this.cancel();
      if (shorter.length) this.#run(shorter);
    }, exact.length ? AMBIGUOUS_TIMEOUT_MS : PENDING_TIMEOUT_MS);
  }

  #clearTimer(): void {
    if (this.#timer === null) return;
    const clear = this.#deps.clearTimeout ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
    clear(this.#timer);
    this.#timer = null;
  }

  /** Candidates allowed in this focus context, in priority order. */
  #eligible(candidates: Candidate[] | undefined, ctx: FocusContext): Candidate[] {
    if (!candidates?.length) return [];
    const restricted = ctx.textField || ctx.editorPanel || ctx.modal;
    const out: { candidate: Candidate; rank: number }[] = [];
    candidates.forEach((candidate, index) => {
      const scope = this.#deps.scopeOf(candidate.command);
      if (!scope) return;
      if (restricted) {
        if (scope === "editor" && !(ctx.editorPanel && !ctx.modal && PANEL_COMMANDS.has(candidate.command))) return;
      } else if (scope === "editor" && !ctx.editor) {
        return;
      }
      const rank = (candidate.source === "user" ? 0 : 2) + (scope === "editor" ? 0 : 1);
      out.push({ candidate, rank: rank * 1000 + index });
    });
    return out.sort((a, b) => a.rank - b.rank).map((entry) => entry.candidate);
  }

  #run(candidates: Candidate[]): boolean {
    for (const candidate of candidates) {
      if (this.#deps.execute(candidate.command)) return true;
    }
    return false;
  }
}

function consume(event: KeyboardEvent): void {
  event.preventDefault();
  event.stopPropagation();
}
