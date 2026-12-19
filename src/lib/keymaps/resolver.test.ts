import { beforeEach, describe, expect, it } from "vitest";
import type { KeymapPreset } from "../core/types";
import type { Platform } from "./keys";
import { KeyResolver, isAppChord, type CommandScope, type FocusContext, type ModalHooks } from "./resolver";
import { computeBindings } from "./state.svelte";

interface Harness {
  resolver: KeyResolver;
  ran: string[];
  pending: (string | null)[];
  ctx: FocusContext;
  /** Commands that report "not handled". */
  declined: Set<string>;
  timers: { fn: () => void; ms: number }[];
  hooks: { value: ModalHooks | null };
  press(key: string, code: string, mods?: string): KeyboardEvent;
}

const SCOPES: Record<string, CommandScope> = {
  "file.save": "global",
  "file.saveAs": "global",
  "file.openFolder": "global",
  "app.commandPalette": "global",
  "app.keybindings": "global",
  "view.toggleSidebar": "global",
  "view.zoomOut": "global",
  "edit.find": "global",
  "edit.undo": "editor",
  "edit.selectAll": "editor",
  "edit.findNext": "editor",
  "edit.deleteLine": "editor",
  "format.bold": "editor",
  "format.link": "editor",
  "format.heading1": "editor",
  "edit.toggleComment": "editor",
  "edit.indent": "editor",
  "edit.unfold": "editor",
  "custom.prefix": "global",
};

function harness(
  options: { preset?: KeymapPreset; overrides?: Record<string, string[]>; platform?: Platform } = {},
): Harness {
  const platform = options.platform ?? "linux";
  const bindings = computeBindings(options.preset ?? "vscode", options.overrides ?? {}, platform).compiled;
  const h: Harness = {
    ran: [],
    pending: [],
    ctx: { editor: true, editorPanel: false, textField: false, modal: false },
    declined: new Set(),
    timers: [],
    hooks: { value: null },
    resolver: null as unknown as KeyResolver,
    press(key, code, mods = "") {
      const has = (m: string) => mods.split("+").includes(m);
      const event = new KeyboardEvent("keydown", {
        key,
        code,
        ctrlKey: has("ctrl"),
        altKey: has("alt"),
        shiftKey: has("shift"),
        metaKey: has("meta"),
        cancelable: true,
        bubbles: true,
      });
      h.resolver.handleEvent(event);
      return event;
    },
  };
  h.resolver = new KeyResolver({
    platform: () => platform,
    bindings: () => bindings,
    scopeOf: (id) => SCOPES[id],
    execute: (id) => {
      if (h.declined.has(id)) return false;
      h.ran.push(id);
      return true;
    },
    context: () => h.ctx,
    hooks: () => h.hooks.value,
    onPending: (sequence) => h.pending.push(sequence),
    setTimeout: (fn, ms) => {
      const timer = { fn, ms };
      h.timers.push(timer);
      return timer;
    },
    clearTimeout: (handle) => {
      h.timers = h.timers.filter((t) => t !== handle);
    },
  });
  return h;
}

describe("KeyResolver - single chords", () => {
  let h: Harness;
  beforeEach(() => (h = harness()));

  it("runs the bound command and consumes the event", () => {
    const event = h.press("s", "KeyS", "ctrl");
    expect(h.ran).toEqual(["file.save"]);
    expect(event.defaultPrevented).toBe(true);
  });

  it("lets unbound keys through", () => {
    const event = h.press("q", "KeyQ", "ctrl+shift");
    expect(h.ran).toEqual([]);
    expect(event.defaultPrevented).toBe(false);
    expect(h.press("a", "KeyA").defaultPrevented).toBe(false);
  });

  it("lets the key through when the command does not handle it", () => {
    h.declined.add("file.save");
    const event = h.press("s", "KeyS", "ctrl");
    expect(event.defaultPrevented).toBe(false);
  });

  it("tries shared sequences in order: editor command first in the editor, global elsewhere", () => {
    h.press("b", "KeyB", "ctrl");
    expect(h.ran).toEqual(["format.bold"]);
    h.ctx = { editor: false, editorPanel: false, textField: false, modal: false };
    h.press("b", "KeyB", "ctrl");
    expect(h.ran).toEqual(["format.bold", "view.toggleSidebar"]);
  });

  it("falls back to the next candidate when the first one declines", () => {
    h.declined.add("format.bold");
    h.press("b", "KeyB", "ctrl");
    expect(h.ran).toEqual(["view.toggleSidebar"]);
  });

  it("editor-scoped commands only fire while the editor has focus", () => {
    h.ctx = { editor: false, editorPanel: false, textField: false, modal: false };
    const event = h.press("z", "KeyZ", "ctrl");
    expect(h.ran).toEqual([]);
    expect(event.defaultPrevented).toBe(false);
  });

  it("ignores events while suspended", () => {
    const resume = h.resolver.suspend();
    expect(h.press("s", "KeyS", "ctrl").defaultPrevented).toBe(false);
    resume();
    h.press("s", "KeyS", "ctrl");
    expect(h.ran).toEqual(["file.save"]);
  });

  it("works with AZERTY events", () => {
    h.press("&", "Digit1", "ctrl");
    h.press("/", "Period", "ctrl+shift");
    h.press("-", "Digit6", "ctrl");
    expect(h.ran).toEqual(["format.heading1", "edit.toggleComment", "view.zoomOut"]);
  });

  it("reaches bracket shortcuts by key position on AZERTY", () => {
    h.press("$", "BracketRight", "ctrl"); // AZERTY "$" sits on the US "]" key
    h.press("£", "BracketRight", "ctrl+shift");
    expect(h.ran).toEqual(["edit.indent", "edit.unfold"]);
  });

  it("an auto-repeated prefix key does not complete a sequence", () => {
    h.press("k", "KeyK", "ctrl");
    const repeat = new KeyboardEvent("keydown", { key: "k", code: "KeyK", ctrlKey: true, repeat: true, cancelable: true });
    h.resolver.handleEvent(repeat);
    expect(repeat.defaultPrevented).toBe(true);
    expect(h.ran).toEqual([]);
    expect(h.resolver.pending).toEqual(["ctrl+k"]);
  });

  it("never treats AltGr typing as a shortcut", () => {
    const h2 = harness({ overrides: { "app.keybindings": ["ctrl+alt+5"] }, platform: "windows" });
    const event = h2.press("[", "Digit5", "ctrl+alt");
    expect(h2.ran).toEqual([]);
    expect(event.defaultPrevented).toBe(false);
  });
});

describe("KeyResolver - text fields, panels and modals", () => {
  let h: Harness;
  beforeEach(() => (h = harness()));

  it("keeps native editing keys in text fields", () => {
    h.ctx = { editor: false, editorPanel: false, textField: true, modal: false };
    expect(h.press("a", "KeyA", "ctrl").defaultPrevented).toBe(false); // select all in the field
    expect(h.press("z", "KeyZ", "ctrl").defaultPrevented).toBe(false);
    expect(h.press("ArrowUp", "ArrowUp", "alt").defaultPrevented).toBe(false); // moveLineUp is editor scoped anyway
    expect(h.ran).toEqual([]);
  });

  it("still runs global application chords from a text field", () => {
    h.ctx = { editor: false, editorPanel: false, textField: true, modal: false };
    h.press("P", "KeyP", "ctrl+shift");
    h.press("s", "KeyS", "ctrl");
    expect(h.ran).toEqual(["app.commandPalette", "file.save"]);
  });

  it("does not start a sequence with a native chord in a text field (Emacs C-x stays Cut)", () => {
    const emacs = harness({ preset: "emacs" });
    emacs.ctx = { editor: false, editorPanel: false, textField: true, modal: false };
    expect(emacs.press("x", "KeyX", "ctrl").defaultPrevented).toBe(false);
    expect(emacs.resolver.pending).toEqual([]);
  });

  it("allows find commands in the editor search panel, leaves Enter/Escape/typing to it", () => {
    h.ctx = { editor: false, editorPanel: true, textField: false, modal: false };
    h.press("F3", "F3");
    expect(h.ran).toEqual(["edit.findNext"]);
    expect(h.press("Enter", "Enter").defaultPrevented).toBe(false);
    expect(h.press("Escape", "Escape").defaultPrevented).toBe(false);
    expect(h.press("x", "KeyX").defaultPrevented).toBe(false);
    expect(h.press("z", "KeyZ", "ctrl").defaultPrevented).toBe(false);
    // Formatting must not hit the document while typing a query.
    h.press("b", "KeyB", "ctrl");
    expect(h.ran).toEqual(["edit.findNext", "view.toggleSidebar"]);
  });

  it("never consumes Escape, Tab, Enter or arrows while a modal is open", () => {
    const h2 = harness({ overrides: { "app.keybindings": ["escape"], "file.saveAs": ["ctrl+tab"], "file.openFolder": ["ctrl+enter"] } });
    h2.ctx = { editor: false, editorPanel: false, textField: false, modal: true };
    expect(h2.press("Escape", "Escape").defaultPrevented).toBe(false);
    expect(h2.press("Tab", "Tab", "ctrl").defaultPrevented).toBe(false);
    expect(h2.press("Enter", "Enter", "ctrl").defaultPrevented).toBe(false);
    expect(h2.press("ArrowDown", "ArrowDown").defaultPrevented).toBe(false);
    expect(h2.ran).toEqual([]);
    // Global chords with modifiers still work.
    h2.press("P", "KeyP", "ctrl+shift");
    expect(h2.ran).toEqual(["app.commandPalette"]);
  });

  it("cancels a pending sequence on Escape in a modal without consuming the Escape", () => {
    h.ctx = { editor: false, editorPanel: false, textField: false, modal: true };
    h.press("k", "KeyK", "ctrl");
    expect(h.resolver.pending).toEqual(["ctrl+k"]);
    const escape = h.press("Escape", "Escape");
    expect(escape.defaultPrevented).toBe(false);
    expect(h.resolver.pending).toEqual([]);
  });
});

describe("KeyResolver - sequences", () => {
  let h: Harness;
  beforeEach(() => (h = harness()));

  it("runs a two-chord sequence and exposes the pending prefix", () => {
    const first = h.press("k", "KeyK", "ctrl");
    expect(first.defaultPrevented).toBe(true);
    expect(h.resolver.pending).toEqual(["ctrl+k"]);
    expect(h.pending).toEqual(["mod+k"]);
    const second = h.press("s", "KeyS", "ctrl");
    expect(second.defaultPrevented).toBe(true);
    expect(h.ran).toEqual(["app.keybindings"]);
    expect(h.pending).toEqual(["mod+k", null]);
  });

  it("swallows an unknown continuation", () => {
    h.press("k", "KeyK", "ctrl");
    const event = h.press("q", "KeyQ");
    expect(event.defaultPrevented).toBe(true);
    expect(h.ran).toEqual([]);
    expect(h.resolver.pending).toEqual([]);
  });

  it("cancels on Escape and on timeout", () => {
    h.press("k", "KeyK", "ctrl");
    expect(h.press("Escape", "Escape").defaultPrevented).toBe(true);
    expect(h.resolver.pending).toEqual([]);
    h.press("k", "KeyK", "ctrl");
    expect(h.timers).toHaveLength(1);
    h.timers[0].fn();
    expect(h.resolver.pending).toEqual([]);
    expect(h.ran).toEqual([]);
  });

  it("consumes a completed sequence even when its command declines", () => {
    h.declined.add("app.keybindings");
    h.press("k", "KeyK", "ctrl");
    expect(h.press("s", "KeyS", "ctrl").defaultPrevented).toBe(true);
  });

  it("Emacs C-x C-s and the cancel chord C-g", () => {
    const emacs = harness({ preset: "emacs" });
    emacs.hooks.value = { cancelChords: ["ctrl+g"] };
    emacs.press("x", "KeyX", "ctrl");
    emacs.press("s", "KeyS", "ctrl");
    expect(emacs.ran).toEqual(["file.save"]);
    emacs.press("x", "KeyX", "ctrl");
    emacs.press("g", "KeyG", "ctrl");
    expect(emacs.resolver.pending).toEqual([]);
    expect(emacs.ran).toEqual(["file.save"]);
  });

  it("gives unknown Emacs continuations back to the editor extension", () => {
    const emacs = harness({ preset: "emacs" });
    const replayed: string[][] = [];
    emacs.hooks.value = {
      replay: (events) => {
        replayed.push(events.map((e) => e.key));
        return true;
      },
    };
    emacs.press("x", "KeyX", "ctrl");
    const event = emacs.press("x", "KeyX", "ctrl"); // C-x C-x: exchange point and mark
    expect(replayed).toEqual([["x", "x"]]);
    expect(event.defaultPrevented).toBe(true);
    // After a completed sequence, plain typing is not affected.
    emacs.press("x", "KeyX", "ctrl");
    emacs.press("s", "KeyS", "ctrl");
    expect(emacs.press("h", "KeyH").defaultPrevented).toBe(false);
  });

  it("a prefix that is also a binding: the sequence wins, the short one runs otherwise", () => {
    const h2 = harness({ overrides: { "custom.prefix": ["ctrl+k"] } });
    h2.press("k", "KeyK", "ctrl");
    expect(h2.ran).toEqual([]);
    h2.press("s", "KeyS", "ctrl");
    expect(h2.ran).toEqual(["app.keybindings"]);
    // A chord that does not continue: run the short binding, then the chord on its own.
    h2.press("k", "KeyK", "ctrl");
    h2.press("s", "KeyS", "ctrl+shift");
    expect(h2.ran).toEqual(["app.keybindings", "custom.prefix", "file.saveAs"]);
    // Timeout: run the short binding.
    h2.press("k", "KeyK", "ctrl");
    h2.timers.at(-1)!.fn();
    expect(h2.ran.at(-1)).toBe("custom.prefix");
  });

  it("user overrides replace and unbind preset keys", () => {
    const h2 = harness({ overrides: { "file.save": ["ctrl+alt+s"], "format.bold": [] } });
    expect(h2.press("s", "KeyS", "ctrl").defaultPrevented).toBe(false);
    h2.press("s", "KeyS", "ctrl+alt");
    h2.press("b", "KeyB", "ctrl");
    expect(h2.ran).toEqual(["file.save", "view.toggleSidebar"]);
  });
});

describe("KeyResolver - Vim", () => {
  it("leaves the Ctrl keys Vim uses to Vim while the editor has focus", () => {
    const h = harness({ preset: "vim" });
    h.hooks.value = { yieldChord: (chord) => ["ctrl+b", "ctrl+f", "ctrl+d"].includes(chord) };
    expect(h.press("b", "KeyB", "ctrl").defaultPrevented).toBe(false);
    expect(h.press("f", "KeyF", "ctrl").defaultPrevented).toBe(false);
    expect(h.ran).toEqual([]);
    h.press("s", "KeyS", "ctrl");
    expect(h.ran).toEqual(["file.save"]);
  });
});

describe("isAppChord", () => {
  it("classifies chords", () => {
    expect(isAppChord("ctrl+shift+p", "linux")).toBe(true);
    expect(isAppChord("f1", "linux")).toBe(true);
    expect(isAppChord("ctrl+a", "linux")).toBe(false);
    expect(isAppChord("ctrl+shift+z", "linux")).toBe(false);
    expect(isAppChord("shift+a", "linux")).toBe(false);
    expect(isAppChord("alt+x", "linux")).toBe(true);
    expect(isAppChord("alt+x", "mac")).toBe(false);
    expect(isAppChord("ctrl+e", "mac")).toBe(false);
    expect(isAppChord("meta+e", "mac")).toBe(true);
    expect(isAppChord("ctrl+tab", "linux")).toBe(true);
    expect(isAppChord("ctrl+tab", "linux", true)).toBe(false);
    expect(isAppChord("tab", "linux")).toBe(false);
  });
});
