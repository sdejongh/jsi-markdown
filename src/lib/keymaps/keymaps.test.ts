import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { history, insertNewline, undoDepth } from "@codemirror/commands";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { getCM } from "@replit/codemirror-vim";
import { registerCommands } from "../core/commands.svelte";
import { settings } from "../core/settings.svelte";
import { setLocale } from "../i18n/index.svelte";
import {
  chordFromEvent,
  editorKeymapExtension,
  findConflicts,
  formatKey,
  getBindings,
  getBindingsFor,
  getDefaultKeys,
  initKeymaps,
  modalStatus,
  pendingSequence,
  resetAllUserKeys,
  resetUserKeys,
  setPlatformOverride,
  setUserKeys,
  suspendKeymaps,
  whenEditorKeymapReady,
} from "./index";
import { watch } from "./test-utils.svelte";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  setPlatformOverride("linux");
  settings.value.keybindings = { preset: "vscode", overrides: {} };
  setLocale("en");
});

afterEach(() => {
  setPlatformOverride(null);
  settings.value.keybindings = { preset: "vscode", overrides: {} };
});

describe("public API", () => {
  it("getBindingsFor / getDefaultKeys / overrides", () => {
    expect(getBindingsFor("file.save")).toEqual([{ command: "file.save", key: "mod+s", source: "preset" }]);
    setUserKeys("file.save", ["Ctrl+Alt+S", "bogus+"]);
    expect(getBindingsFor("file.save")).toEqual([{ command: "file.save", key: "ctrl+alt+s", source: "user" }]);
    expect(getDefaultKeys("file.save")).toEqual(["mod+s"]);
    setUserKeys("file.save", []);
    expect(getBindingsFor("file.save")).toEqual([]);
    expect(getBindings().some((b) => b.command === "file.save")).toBe(false);
    resetUserKeys("file.save");
    expect(getBindingsFor("file.save")[0].key).toBe("mod+s");
    setUserKeys("file.save", ["f12"]);
    setUserKeys("file.open", ["f11"]);
    resetAllUserKeys();
    expect(settings.value.keybindings.overrides).toEqual({});
    expect(getBindingsFor("file.open")[0].key).toBe("mod+o");
  });

  it("applies overrides on top of any preset", () => {
    setUserKeys("file.save", ["f12"]);
    settings.value.keybindings.preset = "emacs";
    expect(getBindingsFor("file.save")[0]).toEqual({ command: "file.save", key: "f12", source: "user" });
    expect(getDefaultKeys("file.save")).toEqual(["ctrl+x ctrl+s"]);
  });

  it("findConflicts compares physical sequences", () => {
    expect(findConflicts("ctrl+b").sort()).toEqual(["format.bold", "view.toggleSidebar"]);
    expect(findConflicts("mod+b", "format.bold")).toEqual(["view.toggleSidebar"]);
    expect(findConflicts("ctrl+alt+shift+f9")).toEqual([]);
    expect(findConflicts("not a key+")).toEqual([]);
  });

  it("formatKey is platform aware and translated", () => {
    expect(formatKey("mod+shift+p")).toBe("Ctrl+Shift+P");
    setLocale("fr");
    expect(formatKey("mod+shift+enter")).toBe("Ctrl+Maj+Entrée");
    setPlatformOverride("mac");
    expect(formatKey("mod+shift+p")).toBe("⇧⌘P");
  });

  it("chordFromEvent returns the stored form", () => {
    const event = (init: KeyboardEventInit) => new KeyboardEvent("keydown", init);
    expect(chordFromEvent(event({ key: "P", code: "KeyP", ctrlKey: true, shiftKey: true }))).toBe("mod+shift+p");
    expect(chordFromEvent(event({ key: "Control", code: "ControlLeft", ctrlKey: true }))).toBeNull();
    setPlatformOverride("mac");
    expect(chordFromEvent(event({ key: "s", code: "KeyS", metaKey: true }))).toBe("mod+s");
    expect(chordFromEvent(event({ key: "g", code: "KeyG", ctrlKey: true }))).toBe("ctrl+g");
  });

  it("getters are reactive on settings", async () => {
    const seen: string[] = [];
    const stop = watch(() => {
      seen.push(getBindingsFor("file.save").map((b) => b.key).join(","));
    });
    await tick();
    settings.value.keybindings.preset = "emacs";
    await tick();
    setUserKeys("file.save", ["f12"]);
    await tick();
    stop();
    expect(seen).toEqual(["mod+s", "ctrl+x ctrl+s", "f12"]);
  });
});

describe("global handler", () => {
  it("resolves sequences through the registry and reports the pending prefix", () => {
    const ran: string[] = [];
    const unregister = registerCommands([
      { id: "app.keybindings", title: "x", category: "app", run: () => void ran.push("app.keybindings") },
      { id: "file.save", title: "x", category: "file", run: () => void ran.push("file.save") },
    ]);
    const dispose = initKeymaps();
    const press = (init: KeyboardEventInit) => {
      const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
      document.body.dispatchEvent(event);
      return event;
    };
    try {
      expect(press({ key: "s", code: "KeyS", ctrlKey: true }).defaultPrevented).toBe(true);
      press({ key: "k", code: "KeyK", ctrlKey: true });
      expect(pendingSequence()).toBe("mod+k");
      press({ key: "s", code: "KeyS", ctrlKey: true });
      expect(pendingSequence()).toBeNull();
      expect(ran).toEqual(["file.save", "app.keybindings"]);

      const resume = suspendKeymaps();
      expect(press({ key: "s", code: "KeyS", ctrlKey: true }).defaultPrevented).toBe(false);
      resume();
    } finally {
      dispose();
      unregister();
    }
    expect(press({ key: "s", code: "KeyS", ctrlKey: true }).defaultPrevented).toBe(false);
  });
});

describe("editor extension", () => {
  it("switches Vim/Emacs on and off live across document states, keeping history", async () => {
    const extensions = [history(), editorKeymapExtension()];
    // Same shared instance every call.
    expect(editorKeymapExtension()).toBe(extensions[1]);
    const stateA = EditorState.create({ doc: "alpha", extensions });
    const stateB = EditorState.create({ doc: "beta", extensions });
    const parent = document.createElement("div");
    document.body.append(parent);
    const view = new EditorView({ state: stateA, parent });
    try {
      view.dispatch({ selection: { anchor: 5 } });
      insertNewline(view);
      expect(undoDepth(view.state)).toBe(1);
      expect(getCM(view)).toBeNull();

      settings.value.keybindings.preset = "vim";
      await tick();
      await whenEditorKeymapReady();
      expect(getCM(view)).not.toBeNull();
      expect(modalStatus()).toBe("NORMAL");
      expect(undoDepth(view.state)).toBe(1);

      // A state created before the switch is brought up to date when shown.
      const savedA = view.state;
      view.setState(stateB);
      await tick();
      expect(getCM(view)).not.toBeNull();

      settings.value.keybindings.preset = "emacs";
      await tick();
      await whenEditorKeymapReady();
      expect(getCM(view)).toBeNull();
      expect(view.dom.classList.contains("jsi-emacs")).toBe(true);
      expect(modalStatus()).toBeNull();

      view.setState(savedA);
      await tick();
      expect(getCM(view)).toBeNull();
      expect(view.dom.classList.contains("jsi-emacs")).toBe(true);
      expect(undoDepth(view.state)).toBe(1);
      expect(view.state.doc.toString()).toBe("alpha\n");

      settings.value.keybindings.preset = "vscode";
      await tick();
      await tick();
      expect(view.dom.classList.contains("jsi-emacs")).toBe(false);
      expect(getCM(view)).toBeNull();
      expect(modalStatus()).toBeNull();
    } finally {
      view.destroy();
      parent.remove();
    }
  });

  it("Emacs: layout-aware keys, C-x sequences given back to the extension", async () => {
    settings.value.keybindings.preset = "emacs";
    await tick();
    const parent = document.createElement("div");
    document.body.append(parent);
    const view = new EditorView({ state: EditorState.create({ doc: "one two\nthree", extensions: [history(), editorKeymapExtension()] }), parent });
    const dispose = initKeymaps();
    try {
      await whenEditorKeymapReady();
      await tick();
      view.focus();
      const press = (init: KeyboardEventInit) => {
        const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
        view.contentDOM.dispatchEvent(event);
        return event;
      };
      view.dispatch({ selection: { anchor: 3 } });
      // AZERTY: the key labelled E sits at KeyE, A at KeyQ. C-a = line start.
      press({ key: "a", code: "KeyQ", ctrlKey: true });
      expect(view.state.selection.main.head).toBe(0);
      press({ key: "e", code: "KeyE", ctrlKey: true });
      expect(view.state.selection.main.head).toBe(7);
      // C-x h is bound to the registry (selectAll), C-x C-x is replayed to the extension.
      press({ key: "x", code: "KeyX", ctrlKey: true });
      expect(pendingSequence()).toBe("mod+x");
      press({ key: "Escape", code: "Escape" });
      expect(pendingSequence()).toBeNull();
      // C-k kills to the end of the line, C-y yanks it back.
      view.dispatch({ selection: { anchor: 3 } });
      press({ key: "k", code: "KeyK", ctrlKey: true });
      expect(view.state.doc.toString()).toBe("one\nthree");
      press({ key: "e", code: "KeyE", ctrlKey: true });
      press({ key: "y", code: "KeyZ", ctrlKey: true }); // QWERTZ: Y is at KeyZ
      expect(view.state.doc.toString()).toBe("one two\nthree");
      // C-SPC sets the mark: status shows it.
      press({ key: " ", code: "Space", ctrlKey: true });
      expect(modalStatus()).toBe("MARK");
    } finally {
      dispose();
      view.destroy();
      parent.remove();
    }
  });
});
