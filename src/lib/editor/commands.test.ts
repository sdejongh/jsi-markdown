import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView, runScopeHandlers } from "@codemirror/view";
import { highlightTree } from "@lezer/highlight";
import { syntaxTree, ensureSyntaxTree } from "@codemirror/language";
import { getCommand, isCommandEnabled } from "../core/commands.svelte";
import { hasTranslation } from "../i18n/index.svelte";
import { EDIT_COMMANDS, EDITOR_COMMAND_IDS } from "./command-ids";
import { registerEditorCommands } from "./commands";
import { editor } from "./controller";
import { buildExtensions, defaultEditorConfig } from "./extensions";
import { PHRASE_KEYS } from "./phrases";
import { markdownHighlightStyle } from "./theme";

describe("editor commands", () => {
  it("registers every contract id with en and fr titles", () => {
    const dispose = registerEditorCommands();
    try {
      for (const id of EDITOR_COMMAND_IDS) {
        const command = getCommand(id);
        expect(command, id).toBeDefined();
        expect(command!.title).toBe(`editor.cmd.${id}`);
        expect(hasTranslation(command!.title, "en"), `${id} en`).toBe(true);
        expect(hasTranslation(command!.title, "fr"), `${id} fr`).toBe(true);
      }
      expect(getCommand("edit.find")!.scope).toBe("global");
      expect(getCommand("edit.goToLine")!.scope).toBe("global");
      expect(getCommand("format.bold")!.scope).toBe("editor");
      expect(EDIT_COMMANDS.length).toBeGreaterThan(0);
    } finally {
      dispose();
    }
  });

  it("is disabled without an editor view", () => {
    const dispose = registerEditorCommands();
    try {
      expect(isCommandEnabled("format.bold")).toBe(false);
      expect(isCommandEnabled("edit.toggleWordWrap")).toBe(true);
    } finally {
      dispose();
    }
  });

  it("translates every CodeMirror phrase in both locales", () => {
    for (const key of Object.values(PHRASE_KEYS)) {
      expect(hasTranslation(key, "en"), key).toBe(true);
      expect(hasTranslation(key, "fr"), key).toBe(true);
    }
  });
});

describe("source highlighting", () => {
  it("gives list and heading marks their own style", () => {
    const state = EditorState.create({
      doc: "# Title\n\n- item\n- [ ] task\n",
      extensions: buildExtensions(editor.slots, defaultEditorConfig, { live: {}, extra: [] }),
    });
    const tree = ensureSyntaxTree(state, state.doc.length, 1000) ?? syntaxTree(state);
    const classes = new Map<string, string>();
    highlightTree(tree, markdownHighlightStyle, (from, to, cls) => {
      classes.set(state.sliceDoc(from, to), cls);
    });
    const listClass = classes.get("-");
    const headerMarkClass = classes.get("#");
    expect(listClass).toBeDefined();
    expect(headerMarkClass).toBeDefined();
    expect(listClass).not.toBe(headerMarkClass);
  });
});

describe("editing keys", () => {
  function viewWith(doc: string, cursor: number) {
    const parent = document.createElement("div");
    document.body.append(parent);
    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc,
        selection: { anchor: cursor },
        extensions: buildExtensions(editor.slots, defaultEditorConfig, { live: {}, extra: [] }),
      }),
    });
    const press = (key: string, shiftKey = false) =>
      runScopeHandlers(view, new KeyboardEvent("keydown", { key, shiftKey, bubbles: true }), "editor");
    return { view, press, done: () => (view.destroy(), parent.remove()) };
  }

  it("indents with spaces to the next tab stop outside lists", () => {
    const { view, press, done } = viewWith("abc", 1);
    expect(press("Tab")).toBe(true);
    expect(view.state.doc.toString()).toBe("a bc");
    done();
  });

  it("indents list items as a whole", () => {
    const { view, press, done } = viewWith("- item", 3);
    expect(press("Tab")).toBe(true);
    expect(view.state.doc.toString()).toBe("  - item");
    expect(press("Tab", true)).toBe(true);
    expect(view.state.doc.toString()).toBe("- item");
    done();
  });

  it("deletes an empty bracket pair with Backspace", () => {
    const { view, press, done } = viewWith("a()", 2);
    expect(press("Backspace")).toBe(true);
    expect(view.state.doc.toString()).toBe("a");
    done();
  });
});
