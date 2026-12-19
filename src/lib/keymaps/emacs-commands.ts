/**
 * Registration of the Emacs key table and commands of @replit/codemirror-emacs.
 *
 * Why this exists: the package registers its key bindings and named commands
 * with top-level calls annotated `/*@__PURE__*\/` (`EmacsHandler.bindKey(...)`
 * in a loop, `EmacsHandler.addCommands({...})`). Bundlers honour the
 * annotation and drop those calls, so under Vite (dev pre-bundling and the
 * production build) `EmacsHandler` knows no key at all. We redo the
 * registration from the exported `emacsKeys` table, with the named commands
 * ported from the package (MIT License, Copyright (C) 2018-2021 by Marijn
 * Haverbeke and others), plus the few names the package references without
 * defining (gotoline, findnext, replace...), mapped to registry commands.
 */
import { selectGroupBackward, selectGroupForward, simplifySelection, undo } from "@codemirror/commands";
import { findNext, findPrevious } from "@codemirror/search";
import { EditorSelection } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { executeCommand } from "../core/commands.svelte";

type Mark = number[] | null | undefined;

/** The part of `EmacsHandler` used by the commands. */
export interface EmacsHandlerApi {
  view: EditorView;
  $data: { count?: number | null; keyChain: string; lastCommand: string | null };
  $emacsMark?: Mark;
  $emacsMarkRing: Mark[];
  emacsMark(): Mark;
  setEmacsMark(mark?: Mark): void;
  pushEmacsMark(mark?: Mark, activate?: boolean): void;
  popEmacsMark(): Mark;
  getCopyText(): string;
  clearSelection(): boolean;
  onPaste(text: string): void;
  selectionToEmacsMark(): number[];
}

interface EmacsHandlerStatic {
  bindKey(keyGroup: string, command: unknown): void;
  addCommands(commands: Record<string, unknown>): void;
}

const killRing = {
  data: [] as string[],
  add(text: string) {
    if (text) this.data.push(text);
    if (this.data.length > 30) this.data.shift();
  },
  append(text: string) {
    const index = this.data.length - 1;
    const current = (this.data[index] ?? "") + (text ?? "");
    if (current) this.data[index] = current;
  },
  get(n = 1) {
    return this.data.slice(this.data.length - n).reverse().join("\n");
  },
  rotate() {
    const last = this.data.pop();
    if (last) this.data.unshift(last);
    return this.get();
  },
};

const run = (id: string) => () => void executeCommand(id);

const commands: Record<string, unknown> = {
  unsetTransientMark(handler: EmacsHandlerApi) {
    handler.setEmacsMark(null);
    return false;
  },
  markWord() {},
  insertstring(handler: EmacsHandlerApi, text: string) {
    const view = handler.view;
    view.dispatch(view.state.replaceSelection(typeof text === "string" ? text : ""), { scrollIntoView: true, userEvent: "input" });
  },
  gotoline: run("edit.goToLine"),
  findnext: (handler: EmacsHandlerApi) => findNext(handler.view),
  findprevious: (handler: EmacsHandlerApi) => findPrevious(handler.view),
  replace: run("edit.replace"),
  focusCommandLine: run("app.commandPalette"),
  selectParagraph(handler: EmacsHandlerApi) {
    const view = handler.view;
    const doc = view.state.doc;
    const head = view.state.selection.main.head;
    const startLine = doc.lineAt(head);
    let start = -1;
    let end = -1;
    let line = startLine;
    while (/\S/.test(line.text) && line.from > 0) {
      start = line.from;
      line = doc.lineAt(line.from - 1);
    }
    if (start === -1) {
      while (!/\S/.test(line.text) && line.to < doc.length) {
        start = line.from;
        line = doc.lineAt(line.to + 1);
      }
    } else {
      line = startLine;
    }
    while (/\S/.test(line.text) && line.to < doc.length) {
      end = line.to;
      line = doc.lineAt(line.to + 1);
    }
    if (end === -1) end = startLine.to;
    view.dispatch({ selection: EditorSelection.create([EditorSelection.range(Math.max(0, start), end)]) });
  },
  goOrSelect: {
    exec(handler: EmacsHandlerApi, args: [(view: EditorView) => boolean, (view: EditorView) => boolean]) {
      (handler.emacsMark() ? args[1] : args[0])(handler.view);
    },
  },
  changeCase(handler: EmacsHandlerApi, args: { dir: number; region?: boolean }) {
    const view = handler.view;
    if (!args.region) {
      handler.clearSelection();
      selectGroupForward(view);
    }
    view.dispatch(
      view.state.changeByRange((range) => {
        const text = view.state.sliceDoc(range.from, range.to);
        const insert = args.dir === 1 ? text.toUpperCase() : text.toLowerCase();
        return { changes: { from: range.from, to: range.to, insert }, range: EditorSelection.cursor(range.from + insert.length) };
      }),
    );
  },
  centerSelection(handler: EmacsHandlerApi) {
    const view = handler.view;
    view.dispatch({ effects: EditorView.scrollIntoView(view.state.selection.main.head, { y: "center" }) });
  },
  recenterTopBottom(handler: EmacsHandlerApi) {
    const view = handler.view;
    view.dispatch({ effects: EditorView.scrollIntoView(view.state.selection.main.head, { y: "center" }) });
  },
  selectRectangularRegion(handler: EmacsHandlerApi) {
    const view = handler.view;
    const ranges = view.state.selection.ranges;
    const next = [];
    if (ranges.length > 1) {
      next.push(EditorSelection.range(ranges[0].from, ranges[ranges.length - 1].to));
    } else {
      const doc = view.state.doc;
      let startLine = doc.lineAt(ranges[0].from);
      const endLine = doc.lineAt(ranges[0].to);
      const startColumn = ranges[0].from - startLine.from;
      const endColumn = ranges[0].to - endLine.from;
      while (startLine.from < endLine.to) {
        next.push(EditorSelection.range(startLine.from + startColumn, startLine.from + endColumn));
        if (startLine.to + 1 >= doc.length) break;
        startLine = doc.lineAt(startLine.to + 1);
      }
    }
    if (next.length) view.dispatch({ selection: EditorSelection.create(next) });
  },
  setMark: {
    exec(handler: EmacsHandlerApi, args?: { count?: number }) {
      const view = handler.view;
      const ranges = view.state.selection.ranges;
      if (args?.count) {
        const newMark = handler.selectionToEmacsMark();
        const mark = handler.popEmacsMark();
        if (mark) {
          view.dispatch({ selection: EditorSelection.create(mark.map((p) => EditorSelection.cursor(p))) });
          handler.$emacsMarkRing.unshift(newMark);
        }
        return;
      }
      const mark = handler.emacsMark();
      const positions = ranges.map((r) => r.head);
      const empty = ranges.every((r) => r.from === r.to);
      if (mark || !empty) {
        handler.clearSelection();
        if (mark) handler.pushEmacsMark(null);
        return;
      }
      handler.pushEmacsMark(positions);
      handler.setEmacsMark(positions);
    },
    readOnly: true,
    handlesCount: true,
  },
  exchangePointAndMark: {
    exec(handler: EmacsHandlerApi, args: { count?: number }) {
      const view = handler.view;
      const selection = view.state.selection;
      const empty = !selection.ranges.some((r) => r.from !== r.to);
      if (!args.count && !empty) {
        view.dispatch({
          selection: EditorSelection.create(selection.ranges.map((r) => EditorSelection.range(r.head, r.anchor)), selection.mainIndex),
        });
        return;
      }
      const ring = handler.$emacsMarkRing;
      const last = ring[ring.length - 1];
      if (!last) return;
      if (args.count) {
        ring[ring.length - 1] = handler.selectionToEmacsMark();
        handler.clearSelection();
        view.dispatch({ selection: EditorSelection.create(last.map((p) => EditorSelection.cursor(p))) });
      } else {
        const n = Math.min(last.length, selection.ranges.length);
        const next = [];
        for (let i = 0; i < n; i++) next.push(EditorSelection.range(selection.ranges[i].head, last[i]));
        if (next.length) view.dispatch({ selection: EditorSelection.create(next) });
      }
    },
    readOnly: true,
    handlesCount: true,
  },
  killWord: {
    exec(handler: EmacsHandlerApi, dir: string) {
      const view = handler.view;
      const selection = view.state.selection;
      view.dispatch({
        selection: EditorSelection.create(selection.ranges.map((r) => EditorSelection.cursor(r.head)), selection.mainIndex),
      });
      if (dir === "left") selectGroupBackward(view);
      else selectGroupForward(view);
      for (const r of view.state.selection.ranges) killRing.add(view.state.sliceDoc(r.from, r.to));
      view.dispatch(view.state.replaceSelection(""));
    },
  },
  killLine: {
    exec(handler: EmacsHandlerApi) {
      handler.pushEmacsMark(null);
      handler.clearSelection();
      const view = handler.view;
      const state = view.state;
      const text: string[] = [];
      const changes = state.selection.ranges.map((range) => {
        const from = range.head;
        const line = state.doc.lineAt(from);
        let to = line.to;
        const rest = state.sliceDoc(from, to);
        // Remove the line break when only whitespace remains after the cursor.
        if (/^\s*$/.test(rest) && to < state.doc.length) {
          to += 1;
          text.push(rest + "\n");
        } else {
          text.push(rest);
        }
        return { from, to, insert: "" };
      });
      if (handler.$data.lastCommand === "killLine") killRing.append(text.join("\n"));
      else killRing.add(text.join("\n"));
      handler.$data.lastCommand = "killLine";
      view.dispatch({ changes });
    },
    keepLastCommand: true,
  },
  yank: {
    exec(handler: EmacsHandlerApi) {
      handler.onPaste(killRing.get());
      handler.$data.lastCommand = "yank";
    },
    keepLastCommand: true,
  },
  yankRotate: {
    exec(handler: EmacsHandlerApi) {
      if (handler.$data.lastCommand !== "yank") return;
      undo(handler.view);
      handler.$emacsMarkRing.pop();
      handler.onPaste(killRing.rotate());
      handler.$data.lastCommand = "yank";
    },
    keepLastCommand: true,
  },
  killRegion: {
    exec(handler: EmacsHandlerApi) {
      killRing.add(handler.getCopyText());
      const view = handler.view;
      view.dispatch(view.state.replaceSelection(""));
      handler.setEmacsMark(null);
    },
  },
  killRingSave: {
    exec(handler: EmacsHandlerApi) {
      const text = handler.getCopyText();
      killRing.add(text);
      handler.clearSelection();
      void navigator.clipboard?.writeText(text).catch(() => {});
    },
    readOnly: true,
  },
  keyboardQuit(handler: EmacsHandlerApi) {
    const view = handler.view;
    const selection = view.state.selection;
    const empty = !selection.ranges.some((r) => r.from !== r.to);
    if (selection.ranges.length > 1 && !empty) {
      view.dispatch({
        selection: EditorSelection.create(selection.ranges.map((r) => EditorSelection.cursor(r.head)), selection.mainIndex),
      });
    } else {
      simplifySelection(view);
    }
    handler.setEmacsMark(null);
    handler.$data.count = null;
  },
};

let registered = false;

/** Register the Emacs key table and commands (once). */
export function registerEmacs(handler: EmacsHandlerStatic, keys: Record<string, unknown>): void {
  if (registered) return;
  registered = true;
  for (const key of Object.keys(keys)) handler.bindKey(key, keys[key]);
  handler.addCommands(commands);
}
