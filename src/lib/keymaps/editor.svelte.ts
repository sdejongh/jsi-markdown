/**
 * Editor side of the key bindings: the CodeMirror extension providing Vim or
 * Emacs editing, shared by every document state.
 *
 * `editorKeymapExtension()` returns one extension instance, installed in every
 * `EditorState` (the editor swaps states with `view.setState`). It contains:
 * - a `Compartment` holding the modal extension of the current preset
 *   (Vim, Emacs or nothing), loaded lazily with `import()` so the default
 *   presets never download it;
 * - a small view plugin outside the compartment that registers every live
 *   view and, whenever a state is shown (plugins are recreated by `setState`)
 *   or the preset changes, reconfigures the compartment if it is stale.
 *   States that are not shown are updated when they are activated.
 *   Reconfiguring keeps the document, selection and undo history.
 */
import { Compartment, type Extension } from "@codemirror/state";
import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { executeCommand } from "../core/commands.svelte";
import { settings } from "../core/settings.svelte";
import type { KeymapPreset } from "../core/types";
import { chordParts, identifyEvent, type Platform } from "./keys";
import { VIM_CTRL_KEYS } from "./presets";
import type { ModalHooks } from "./resolver";
import { status } from "./state.svelte";

type Mode = "none" | "vim" | "emacs";

const compartment = new Compartment();
const views = new Set<EditorView>();
const loaded: Partial<Record<Mode, Extension>> = { none: [] };
const loading = new Map<Mode, Promise<void>>();
let shared: Extension | null = null;
let watching = false;
let platformOf: () => Platform = () => "linux";

function modeOf(preset: KeymapPreset): Mode {
  return preset === "vim" ? "vim" : preset === "emacs" ? "emacs" : "none";
}

function desiredMode(): Mode {
  return modeOf(settings.value.keybindings.preset);
}

/** The extension the compartment should hold now (nothing while the modal one loads). */
function targetContent(): Extension {
  return loaded[desiredMode()] ?? loaded.none!;
}

function syncView(view: EditorView): void {
  if (!views.has(view)) return;
  const target = targetContent();
  if (compartment.get(view.state) === target) return;
  view.dispatch({ effects: compartment.reconfigure(target) });
}

/** Bring every live view up to date with the current preset. */
export function syncEditorKeymaps(): void {
  const mode = desiredMode();
  if (mode !== "none" && !loaded[mode]) void ensureLoaded(mode);
  if (mode === "none" || !loaded[mode]) status.modal = null;
  for (const view of views) syncView(view);
}

/** Resolves once the modal extension of the current preset is loaded and installed. */
export async function whenEditorKeymapReady(): Promise<void> {
  const mode = desiredMode();
  if (mode !== "none") await ensureLoaded(mode);
  syncEditorKeymaps();
}

function ensureLoaded(mode: Mode): Promise<void> {
  if (loaded[mode]) return Promise.resolve();
  let promise = loading.get(mode);
  if (!promise) {
    promise = (mode === "vim" ? loadVim() : loadEmacs()).then((extension) => {
      loaded[mode] = extension;
      syncEditorKeymaps();
    });
    loading.set(mode, promise);
  }
  return promise;
}

const syncPlugin = ViewPlugin.define((view) => {
  views.add(view);
  // Dispatching while the view is being (re)built is not allowed: defer.
  queueMicrotask(() => syncView(view));
  return {
    destroy() {
      views.delete(view);
    },
  };
});

/** The shared editor extension (see the module comment). */
export function editorKeymapExtension(platform: () => Platform): Extension {
  platformOf = platform;
  if (!watching) {
    watching = true;
    $effect.root(() => {
      $effect(() => {
        void settings.value.keybindings.preset;
        syncEditorKeymaps();
      });
    });
  }
  shared ??= [compartment.of(targetContent()), syncPlugin];
  return shared;
}

// --- Vim ------------------------------------------------------------------------------------

const VIM_YIELD = new Set(VIM_CTRL_KEYS.map((key) => `ctrl+${key}`));

function vimMode(mode: string, subMode?: string): void {
  if (mode === "visual") status.modal = subMode === "linewise" ? "visualLine" : subMode === "blockwise" ? "visualBlock" : "visual";
  else if (mode === "insert" || mode === "replace" || mode === "normal") status.modal = mode;
}

let exDefined = false;

async function loadVim(): Promise<Extension> {
  const { vim, getCM, Vim } = await import("@replit/codemirror-vim");
  if (!exDefined) {
    exDefined = true;
    const run = (id: string) => () => void executeCommand(id);
    const chain = (...ids: string[]) => async () => {
      for (const id of ids) if (!(await executeCommand(id))) return;
    };
    type Params = { argString?: string; args?: string[] };
    // Ex commands mapped to registry commands (Vim.defineEx is global: defined once).
    Vim.defineEx("write", "w", (_cm: unknown, params: Params) => void executeCommand(params.args?.length ? "file.saveAs" : "file.save"));
    Vim.defineEx("wall", "wa", run("file.saveAll"));
    Vim.defineEx("wq", "wq", chain("file.save", "file.close"));
    Vim.defineEx("xit", "x", chain("file.save", "file.close"));
    Vim.defineEx("wqall", "wqa", chain("file.saveAll", "app.quit"));
    Vim.defineEx("xall", "xa", chain("file.saveAll", "app.quit"));
    Vim.defineEx("quit", "q", run("file.close"));
    Vim.defineEx("qall", "qa", run("app.quit"));
    Vim.defineEx("edit", "e", (_cm: unknown, params: Params) =>
      void executeCommand((params.argString ?? "").trim() === "!" ? "file.reload" : "file.open"),
    );
    Vim.defineEx("enew", "ene", run("file.new"));
    Vim.defineEx("tabnew", "tabnew", run("file.new"));
    Vim.defineEx("saveas", "sav", run("file.saveAs"));
    Vim.defineEx("bnext", "bn", run("view.nextTab"));
    Vim.defineEx("bprevious", "bp", run("view.previousTab"));
    Vim.defineEx("bNext", "bN", run("view.previousTab"));
    Vim.defineEx("tabnext", "tabn", run("view.nextTab"));
    Vim.defineEx("tabprevious", "tabp", run("view.previousTab"));
    Vim.defineEx("bdelete", "bd", run("file.close"));
    Vim.defineEx("Explore", "Ex", run("view.showFiles"));
    Vim.defineAction("jsiNextTab", () => void executeCommand("view.nextTab"));
    Vim.defineAction("jsiPreviousTab", () => void executeCommand("view.previousTab"));
    Vim.mapCommand("gt", "action", "jsiNextTab", {}, { context: "normal" });
    Vim.mapCommand("gT", "action", "jsiPreviousTab", {}, { context: "normal" });
  }
  const modeTracker = ViewPlugin.define((view) => {
    const cm = getCM(view);
    // Read the sub-mode from the Vim state: some visual-mode signals carry an empty subMode.
    const onChange = (event: { mode: string; subMode?: string }) => {
      const vim = (cm?.state as { vim?: { visualLine?: boolean; visualBlock?: boolean } } | undefined)?.vim;
      const subMode = vim?.visualLine ? "linewise" : vim?.visualBlock ? "blockwise" : event.subMode;
      vimMode(event.mode, subMode);
    };
    cm?.on("vim-mode-change", onChange);
    status.modal = "normal";
    return {
      destroy() {
        cm?.off("vim-mode-change", onChange);
      },
    };
  });
  return [vim(), modeTracker];
}

// --- Emacs ------------------------------------------------------------------------------------

/** Values of `event.code` understood by `EmacsHandler.getKey` for our key names. */
const EMACS_CODES: Record<string, string> = {
  enter: "Enter",
  escape: "Escape",
  tab: "Tab",
  space: "Space",
  backspace: "Backspace",
  delete: "Delete",
  insert: "Insert",
  up: "ArrowUp",
  down: "ArrowDown",
  left: "ArrowLeft",
  right: "ArrowRight",
  home: "Home",
  end: "End",
  pageup: "PageUp",
  pagedown: "PageDown",
  plus: "+",
};

/**
 * The Emacs extension identifies keys by `event.code` (physical position),
 * which puts C-a on the key labelled Q on AZERTY. Hand it a copy of the event
 * whose code follows the logical layout instead (our chord identification).
 */
export function emacsEvent(event: KeyboardEvent, platform: Platform): KeyboardEvent | null {
  const identified = identifyEvent(event, platform);
  if (identified.kind !== "chord") return null;
  const parts = chordParts(identified.chord);
  if (!parts) return null;
  const { modifiers, key } = parts;
  // Plain Enter/Backspace/Delete stay with the editor (Markdown list continuation, bracket pairs).
  if (!modifiers.length && (key === "enter" || key === "backspace" || key === "delete")) return null;
  const code = EMACS_CODES[key] ?? (/^f\d+$/.test(key) ? key.toUpperCase() : key);
  return {
    key: event.key,
    code,
    ctrlKey: modifiers.includes("ctrl"),
    altKey: modifiers.includes("alt"),
    shiftKey: modifiers.includes("shift"),
    metaKey: modifiers.includes("meta"),
  } as KeyboardEvent;
}

interface EmacsHandlerLike {
  handleKeyboard(event: KeyboardEvent): unknown;
  updateMarksOnChange(change: unknown): void;
  $emacsMark?: unknown;
}

const emacsHandlers = new Map<EditorView, EmacsHandlerLike>();

function emacsStatus(handler: EmacsHandlerLike): void {
  status.modal = handler.$emacsMark ? "mark" : null;
}

async function loadEmacs(): Promise<Extension> {
  const [{ EmacsHandler, emacsKeys }, { registerEmacs }] = await Promise.all([
    import("@replit/codemirror-emacs"),
    import("./emacs-commands"),
  ]);
  registerEmacs(EmacsHandler, emacsKeys);
  // Own plugin around EmacsHandler (instead of the package's `emacs()`) so that
  // the key identification can be layout aware and chords can be replayed.
  const plugin = ViewPlugin.fromClass(
    class {
      handler: EmacsHandlerLike;
      constructor(readonly view: EditorView) {
        this.handler = new EmacsHandler(view) as unknown as EmacsHandlerLike;
        emacsHandlers.set(view, this.handler);
        status.modal = null;
      }
      update(update: ViewUpdate) {
        if (update.docChanged) {
          this.handler.$emacsMark = null;
          this.handler.updateMarksOnChange(update.changes);
        }
      }
      destroy() {
        if (emacsHandlers.get(this.view) === this.handler) emacsHandlers.delete(this.view);
      }
    },
    {
      eventHandlers: {
        keydown(event) {
          const copy = emacsEvent(event, platformOf());
          const result = copy ? this.handler.handleKeyboard(copy) : undefined;
          emacsStatus(this.handler);
          return !!result;
        },
        mousedown() {
          this.handler.$emacsMark = null;
          emacsStatus(this.handler);
        },
      },
    },
  );
  return [plugin, EditorView.editorAttributes.of({ class: "jsi-emacs" })];
}

function focusedEmacsHandler(): EmacsHandlerLike | null {
  for (const [view, handler] of emacsHandlers) if (view.hasFocus) return handler;
  return emacsHandlers.size === 1 ? [...emacsHandlers.values()][0] : null;
}

// --- Hooks for the resolver -------------------------------------------------------------------------

const vimHooks: ModalHooks = {
  yieldChord: (chord) => VIM_YIELD.has(chord),
};

const emacsHooks: ModalHooks = {
  cancelChords: ["ctrl+g"],
  replay(events) {
    const handler = focusedEmacsHandler();
    if (!handler) return false;
    let handled = false;
    for (const event of events) {
      const copy = emacsEvent(event, platformOf());
      handled = copy ? !!handler.handleKeyboard(copy) : false;
    }
    emacsStatus(handler);
    return handled;
  },
};

/** Hooks of the current preset's editor extension (only when it is installed). */
export function modalHooks(): ModalHooks | null {
  const mode = desiredMode();
  if (!loaded[mode]) return null;
  return mode === "vim" ? vimHooks : mode === "emacs" ? emacsHooks : null;
}
