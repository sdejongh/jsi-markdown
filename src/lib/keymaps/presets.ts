/**
 * Preset key binding tables: command id -> key sequences (stored form, see
 * `keys.ts`). A value is either the sequences for every platform, or an object
 * with a `default` and per-platform variants (`mac`, `windows`, `linux`) where
 * the original editor differs. An empty list means "deliberately unbound".
 *
 * Commands with no equivalent in an editor fall back to the VS Code preset
 * (Sublime Text and JetBrains are derived from it with their real defaults
 * patched in). Markdown formatting/insertion commands, which none of these
 * editors define, use the same conventions in every table-driven preset:
 * mod+b/i bold/italic, mod+1..6 headings, mod+shift+x strikethrough...
 *
 * Choices made for keyboard layouts and OS conflicts:
 * - no Ctrl+Alt+symbol/digit chord on Windows/Linux (AltGr typing on Windows;
 *   Ctrl+Alt+letter only where it is the original editor's default),
 * - no mod+shift+digit/punctuation for Markdown commands (unreachable on
 *   AZERTY, where Shift is needed to type digits and most punctuation),
 * - no Ctrl+Shift+U (IBus unicode input), Ctrl+Alt+arrows on Linux (GNOME
 *   workspaces), Cmd+Space/Cmd+M/Cmd+H on macOS, browser reload keys.
 *
 * `mod+k` is a chord prefix in VS Code and Sublime Text, so the link command
 * is `mod+k mod+k` there instead of the usual `mod+k`.
 */
import type { KeymapPreset } from "../core/types";
import type { Platform } from "./keys";

type Keys = string[];
export type PresetValue = Keys | { default: Keys; mac?: Keys; windows?: Keys; linux?: Keys };
export type PresetTable = Record<string, PresetValue>;

const nonMac = (keys: Keys, mac: Keys): PresetValue => ({ default: keys, mac });

// --- VS Code (default) --------------------------------------------------------------

/** Markdown formatting and insertion (shared by the table-driven presets). */
const MARKDOWN: PresetTable = {
  "format.bold": ["mod+b"],
  "format.italic": ["mod+i"],
  "format.strikethrough": ["mod+shift+x"],
  "format.inlineCode": ["mod+shift+c", "mod+`"],
  "format.link": ["mod+k mod+k"],
  "format.heading1": ["mod+1"],
  "format.heading2": ["mod+2"],
  "format.heading3": ["mod+3"],
  "format.heading4": ["mod+4"],
  "format.heading5": ["mod+5"],
  "format.heading6": ["mod+6"],
  "format.paragraph": ["mod+k p"],
  "format.headingIncrease": ["mod+k up"],
  "format.headingDecrease": ["mod+k down"],
  "format.blockquote": ["mod+shift+q"],
  "format.bulletList": ["mod+shift+b"],
  "format.orderedList": ["mod+shift+n"],
  "format.taskList": ["mod+k x"],
  "format.toggleTask": nonMac(["alt+c"], ["alt+meta+c"]),
  "format.codeBlock": ["mod+k c"],
  "format.formatTable": ["mod+k mod+f"],
  "format.clear": ["mod+shift+space", "mod+\\"],

  "insert.image": ["mod+k i"],
  "insert.table": ["mod+t"],
  "insert.horizontalRule": ["mod+k -"],
  "insert.mathInline": ["mod+shift+m"],
  "insert.mathBlock": ["mod+k m"],
  "insert.footnote": ["mod+k n"],
  "insert.callout": ["mod+k a"],
  "insert.mermaid": ["mod+k d"],
  "insert.toc": ["mod+k o"],
  "insert.date": ["mod+k mod+d"],
};

export const VSCODE: PresetTable = {
  // File
  "file.new": ["mod+n"],
  "file.open": ["mod+o"],
  "file.openFolder": ["mod+k mod+o"],
  "file.closeFolder": ["mod+k f"],
  "file.save": ["mod+s"],
  "file.saveAs": ["mod+shift+s"],
  "file.saveAll": nonMac(["mod+k s"], ["alt+meta+s"]),
  "file.close": nonMac(["mod+w", "ctrl+f4"], ["mod+w"]),
  // VS Code has no default on Windows/Linux.
  "file.closeOthers": nonMac(["mod+k mod+shift+w"], ["alt+meta+t"]),
  "file.closeAll": ["mod+k mod+w"],
  "file.reopenClosed": ["mod+shift+t"],
  "file.reload": ["mod+k mod+r"],
  "file.reveal": ["mod+k r"],

  // View
  "view.mode.source": ["mod+k 1"],
  "view.mode.split": ["mod+k 2", "mod+k v"],
  "view.mode.live": ["mod+k 3"],
  "view.mode.preview": ["mod+k 4", "mod+shift+v"],
  "view.cycleMode": ["mod+e"],
  // Shares mod+b with format.bold: bold in the editor, sidebar elsewhere.
  "view.toggleSidebar": ["mod+b"],
  "view.showFiles": ["mod+shift+e"],
  "view.showOutline": ["mod+shift+o"],
  "view.collapseOutline": [],
  "view.expandOutline": [],
  "view.showSearch": ["mod+shift+f"],
  "view.toggleStatusBar": ["mod+k b"],
  "view.toggleToolbar": ["mod+k t"],
  "view.toggleZen": ["mod+k z"],
  "view.nextTab": nonMac(["ctrl+pagedown", "ctrl+tab"], ["alt+meta+right", "ctrl+tab"]),
  "view.previousTab": nonMac(["ctrl+pageup", "ctrl+shift+tab"], ["alt+meta+left", "ctrl+shift+tab"]),
  "view.zoomIn": ["mod+=", "mod+shift+=", "mod+plus"],
  "view.zoomOut": ["mod+-", "mod+shift+-"],
  "view.zoomReset": ["mod+0"],
  "view.toggleTheme": ["mod+k mod+t"],

  // Application
  "app.commandPalette": ["mod+shift+p", "f1"],
  "app.quickOpen": ["mod+p"],
  "app.settings": ["mod+,"],
  "app.keybindings": ["mod+k mod+s"],
  "app.about": [], // rarely used: command palette / menu
  "app.quit": ["mod+q"],
  "app.mcp.toggle": [], // security relevant: never toggled by a stray chord

  // Export (the dialog covers every format)
  "export.dialog": ["mod+k e"],
  "export.html": [],
  "export.pdf": [],
  "export.docx": [],
  "export.odt": [],
  "export.epub": [],

  // Edit
  "edit.undo": ["mod+z"],
  "edit.redo": nonMac(["mod+y", "mod+shift+z"], ["mod+shift+z"]),
  "edit.selectAll": ["mod+a"],
  "edit.find": ["mod+f"],
  "edit.replace": nonMac(["mod+h"], ["alt+meta+f"]),
  "edit.findNext": nonMac(["f3"], ["mod+g", "f3"]),
  "edit.findPrevious": nonMac(["shift+f3"], ["mod+shift+g", "shift+f3"]),
  "edit.goToLine": ["ctrl+g"],
  "edit.selectLine": ["mod+l"],
  "edit.selectNextOccurrence": ["mod+d"],
  "edit.selectAllOccurrences": ["mod+shift+l", "mod+f2"],
  "edit.expandSelection": nonMac(["alt+shift+right"], ["ctrl+shift+meta+right"]),
  "edit.shrinkSelection": nonMac(["alt+shift+left"], ["ctrl+shift+meta+left"]),
  "edit.addCursorAbove": { default: ["ctrl+alt+up"], linux: ["alt+shift+up"], mac: ["alt+meta+up"] },
  "edit.addCursorBelow": { default: ["ctrl+alt+down"], linux: ["alt+shift+down"], mac: ["alt+meta+down"] },
  "edit.moveLineUp": ["alt+up"],
  "edit.moveLineDown": ["alt+down"],
  "edit.copyLineUp": { default: ["alt+shift+up"], linux: ["ctrl+alt+shift+up"] },
  "edit.copyLineDown": { default: ["alt+shift+down"], linux: ["ctrl+alt+shift+down"] },
  "edit.deleteLine": ["mod+shift+k"],
  "edit.insertLineBelow": ["mod+enter"],
  "edit.insertLineAbove": ["mod+shift+enter"],
  "edit.joinLines": nonMac(["mod+j"], ["ctrl+j"]),
  "edit.indent": ["mod+]"],
  "edit.outdent": ["mod+["],
  "edit.toggleComment": ["mod+/"],
  "edit.transformUppercase": ["mod+k mod+u"],
  "edit.transformLowercase": ["mod+k mod+l"],
  "edit.fold": nonMac(["ctrl+shift+["], ["alt+meta+["]),
  "edit.unfold": nonMac(["ctrl+shift+]"], ["alt+meta+]"]),
  "edit.foldAll": ["mod+k mod+0"],
  "edit.unfoldAll": ["mod+k mod+j"],
  "edit.toggleWordWrap": ["alt+z"],

  ...MARKDOWN,
};

// --- Sublime Text ---------------------------------------------------------------------

export const SUBLIME: PresetTable = {
  ...VSCODE,
  "view.toggleSidebar": ["mod+k mod+b"],
  "view.toggleZen": ["shift+f11"],
  "edit.selectAllOccurrences": nonMac(["alt+f3"], ["ctrl+meta+g"]),
  "edit.addCursorAbove": { default: ["ctrl+alt+up"], linux: ["alt+shift+up"], mac: ["ctrl+shift+up"] },
  "edit.addCursorBelow": { default: ["ctrl+alt+down"], linux: ["alt+shift+down"], mac: ["ctrl+shift+down"] },
  "edit.moveLineUp": nonMac(["ctrl+shift+up"], ["ctrl+meta+up"]),
  "edit.moveLineDown": nonMac(["ctrl+shift+down"], ["ctrl+meta+down"]),
  "edit.copyLineDown": ["mod+shift+d"],
  "edit.copyLineUp": [], // Sublime Text only duplicates downwards
  "edit.foldAll": ["mod+k mod+1"],
  "edit.unfoldAll": ["mod+k mod+0", "mod+k mod+j"],
};

// --- JetBrains (IntelliJ default keymap / macOS keymap) ----------------------------------

export const JETBRAINS: PresetTable = {
  ...VSCODE,
  "file.new": nonMac(["alt+insert"], ["meta+n"]),
  "file.close": nonMac(["ctrl+f4"], ["meta+w"]),
  "app.commandPalette": nonMac(["mod+shift+a"], ["shift+meta+a"]),
  "app.quickOpen": nonMac(["mod+shift+n", "mod+e"], ["shift+meta+o", "meta+e"]),
  "app.settings": nonMac(["mod+alt+s", "mod+,"], ["meta+,"]),
  "view.cycleMode": ["mod+k mod+e"],
  "view.toggleSidebar": ["mod+shift+f12"],
  "view.showFiles": nonMac(["alt+1"], ["mod+shift+e"]),
  "view.showOutline": nonMac(["alt+7"], ["meta+7"]),
  "view.nextTab": nonMac(["alt+right", "ctrl+tab"], ["ctrl+right", "ctrl+tab"]),
  "view.previousTab": nonMac(["alt+left", "ctrl+shift+tab"], ["ctrl+left", "ctrl+shift+tab"]),
  "view.zoomIn": ["mod+k mod+="],
  "view.zoomOut": ["mod+k mod+-"],
  "view.zoomReset": ["mod+k mod+0"],
  "edit.redo": ["mod+shift+z"],
  "edit.replace": nonMac(["mod+r"], ["meta+r"]),
  "edit.goToLine": nonMac(["ctrl+g"], ["meta+l"]),
  "edit.selectLine": [], // no JetBrains equivalent (mod+w grows to the line)
  "edit.selectNextOccurrence": nonMac(["alt+j"], ["ctrl+g"]),
  "edit.selectAllOccurrences": nonMac(["ctrl+alt+shift+j"], ["ctrl+meta+g"]),
  "edit.expandSelection": nonMac(["mod+w"], ["alt+up"]),
  "edit.shrinkSelection": nonMac(["mod+shift+w"], ["alt+down"]),
  "edit.addCursorAbove": { default: ["ctrl+alt+up"], linux: [], mac: ["alt+meta+up"] },
  "edit.addCursorBelow": { default: ["ctrl+alt+down"], linux: [], mac: ["alt+meta+down"] },
  "edit.moveLineUp": ["alt+shift+up"],
  "edit.moveLineDown": ["alt+shift+down"],
  "edit.copyLineDown": ["mod+d"],
  "edit.copyLineUp": [], // JetBrains only duplicates downwards
  "edit.deleteLine": nonMac(["mod+y"], ["meta+backspace"]),
  "edit.insertLineBelow": ["shift+enter"],
  "edit.insertLineAbove": ["mod+alt+enter"],
  "edit.joinLines": ["ctrl+shift+j"],
  "edit.fold": ["mod+-"],
  "edit.unfold": ["mod+=", "mod+plus"],
  "edit.foldAll": ["mod+shift+-", "mod+k mod+1"], // the second one for AZERTY
  "edit.unfoldAll": ["mod+shift+=", "mod+shift+plus"],
  "format.orderedList": ["mod+k mod+n"],
};

// --- Vim ---------------------------------------------------------------------------------
//
// Modal editing comes from @replit/codemirror-vim. App commands keep the VS Code
// bindings, but while the editor has focus the Ctrl chords Vim uses are left to
// Vim (see VIM_CTRL_KEYS), so e.g. Ctrl+B pages up in the editor and toggles the
// sidebar elsewhere. Bold/italic/quick open get extra chords usable in the editor.

export const VIM: PresetTable = {
  ...VSCODE,
  "format.bold": ["mod+b", "mod+k mod+b"],
  "format.italic": ["mod+i", "mod+k mod+i"],
  "app.quickOpen": ["mod+p", "mod+k mod+p"],
};

/** Ctrl+key chords handled by @replit/codemirror-vim (its default keymap). */
export const VIM_CTRL_KEYS = ["a", "b", "c", "d", "e", "f", "i", "n", "o", "p", "q", "r", "t", "u", "v", "w", "x", "y", "[", "space"];

// --- Emacs -------------------------------------------------------------------------------
//
// Editing keys (C-a, C-e, C-k, C-y, M-w, C-SPC...) come from the Emacs extension.
// App commands use the standard Emacs chords; Markdown commands follow
// markdown-mode (C-c C-s b, C-c C-l...). `ctrl` is Control on every platform, `alt` is Meta.

export const EMACS: PresetTable = {
  "file.new": ["ctrl+x ctrl+n"],
  "file.open": ["ctrl+x ctrl+f"],
  "file.openFolder": ["ctrl+x d"],
  "file.closeFolder": [], // no Emacs equivalent: M-x
  "file.save": ["ctrl+x ctrl+s"],
  "file.saveAs": ["ctrl+x ctrl+w"],
  "file.saveAll": ["ctrl+x s"],
  "file.close": ["ctrl+x k"],
  "file.closeOthers": ["ctrl+x 1"],
  "file.closeAll": ["ctrl+x shift+k"],
  "file.reopenClosed": ["ctrl+shift+t"],
  "file.reload": ["ctrl+x ctrl+v"],
  "file.reveal": ["ctrl+x ctrl+j"],

  "view.mode.source": ["ctrl+c ctrl+c e"],
  "view.mode.split": ["ctrl+c ctrl+c s"],
  "view.mode.live": ["ctrl+c ctrl+c l"],
  "view.mode.preview": ["ctrl+c ctrl+c p"],
  "view.cycleMode": ["ctrl+c ctrl+c ctrl+c"],
  "view.toggleSidebar": ["ctrl+x t t"],
  "view.showFiles": ["ctrl+x p d"],
  "view.showOutline": ["alt+g i"],
  "view.showSearch": ["ctrl+x p g"],
  "view.toggleStatusBar": [], // M-x
  "view.toggleToolbar": [], // M-x
  "view.toggleZen": [], // M-x
  "view.collapseOutline": [], // M-x
  "view.expandOutline": [], // M-x
  "view.nextTab": ["ctrl+x right"],
  "view.previousTab": ["ctrl+x left"],
  "view.zoomIn": ["ctrl+x ctrl+=", "ctrl+x ctrl+plus"],
  "view.zoomOut": ["ctrl+x ctrl+-"],
  "view.zoomReset": ["ctrl+x ctrl+0"],
  "view.toggleTheme": [], // M-x

  "app.commandPalette": ["alt+x"],
  "app.quickOpen": ["ctrl+x b", "ctrl+x p f"],
  "app.settings": [], // M-x
  "app.keybindings": ["ctrl+h b"],
  "app.about": ["ctrl+h ctrl+a"],
  "app.quit": ["ctrl+x ctrl+c"],
  "app.mcp.toggle": [],

  "export.dialog": ["ctrl+c ctrl+e"],
  "export.html": [],
  "export.pdf": [],
  "export.docx": [],
  "export.odt": [],
  "export.epub": [],

  // The C-x sequences the Emacs extension defines are owned by the resolver
  // (C-x is a resolver prefix), so they are bound here to registry commands.
  "edit.undo": ["ctrl+/", "ctrl+x u"],
  "edit.redo": ["ctrl+shift+/", "ctrl+?"], // C-? (ctrl+? is what AZERTY produces)
  "edit.selectAll": ["ctrl+x h"],
  "edit.find": ["ctrl+s"],
  "edit.replace": ["alt+shift+5", "alt+%"],
  "edit.findNext": ["f3"],
  "edit.findPrevious": ["ctrl+r", "shift+f3"],
  "edit.goToLine": ["alt+g g", "alt+g alt+g"],
  "edit.selectLine": [], // C-a C-SPC C-n
  "edit.selectNextOccurrence": ["ctrl+shift+.", "ctrl+>"],
  "edit.selectAllOccurrences": ["ctrl+c ctrl+shift+,", "ctrl+c ctrl+<"],
  "edit.expandSelection": ["ctrl+="],
  "edit.shrinkSelection": ["ctrl+-"],
  "edit.addCursorAbove": ["ctrl+c up"],
  "edit.addCursorBelow": ["ctrl+c down"],
  "edit.moveLineUp": ["alt+up"],
  "edit.moveLineDown": ["alt+down"],
  "edit.copyLineUp": [], // C-c d duplicates downwards
  "edit.copyLineDown": ["ctrl+c d"],
  "edit.deleteLine": ["ctrl+shift+backspace"],
  "edit.insertLineBelow": [], // C-e RET
  "edit.insertLineAbove": [], // C-a C-o
  "edit.joinLines": ["alt+shift+6", "alt+["], // M-^ (AZERTY: the dead ^ key is reported as alt+[)
  "edit.indent": ["ctrl+x tab"],
  "edit.outdent": ["ctrl+x shift+tab"],
  "edit.toggleComment": ["alt+;"],
  "edit.transformUppercase": ["ctrl+x ctrl+u"],
  "edit.transformLowercase": ["ctrl+x ctrl+l"],
  "edit.fold": ["ctrl+c tab"],
  "edit.unfold": ["ctrl+c shift+tab"],
  "edit.foldAll": ["ctrl+c ctrl+t"],
  "edit.unfoldAll": ["ctrl+c ctrl+a"],
  "edit.toggleWordWrap": ["ctrl+x x t"],

  "format.bold": ["ctrl+c ctrl+s b"],
  "format.italic": ["ctrl+c ctrl+s i"],
  "format.strikethrough": ["ctrl+c ctrl+s s"],
  "format.inlineCode": ["ctrl+c ctrl+s c"],
  "format.link": ["ctrl+c ctrl+l"],
  "format.heading1": ["ctrl+c ctrl+s 1"],
  "format.heading2": ["ctrl+c ctrl+s 2"],
  "format.heading3": ["ctrl+c ctrl+s 3"],
  "format.heading4": ["ctrl+c ctrl+s 4"],
  "format.heading5": ["ctrl+c ctrl+s 5"],
  "format.heading6": ["ctrl+c ctrl+s 6"],
  "format.paragraph": ["ctrl+c ctrl+s p"],
  "format.headingIncrease": ["ctrl+c ctrl+="],
  "format.headingDecrease": ["ctrl+c ctrl+-"],
  "format.blockquote": ["ctrl+c ctrl+s q"],
  "format.bulletList": ["ctrl+c ctrl+s u"],
  "format.orderedList": ["ctrl+c ctrl+s o"],
  "format.taskList": ["ctrl+c ctrl+s x"],
  "format.toggleTask": ["ctrl+c ctrl+x ctrl+x"],
  "format.codeBlock": ["ctrl+c ctrl+s shift+c"],
  "format.formatTable": ["ctrl+c ctrl+c t"],
  "format.clear": ["ctrl+c ctrl+k"],

  "insert.image": ["ctrl+c ctrl+i"],
  "insert.table": ["ctrl+c ctrl+s t"],
  "insert.horizontalRule": ["ctrl+c ctrl+s -"],
  "insert.mathInline": ["ctrl+c ctrl+s m"],
  "insert.mathBlock": ["ctrl+c ctrl+s shift+m"],
  "insert.footnote": ["ctrl+c ctrl+s f"],
  "insert.callout": ["ctrl+c ctrl+s n"],
  "insert.mermaid": ["ctrl+c ctrl+s d"],
  "insert.toc": ["ctrl+c ctrl+s shift+t"],
  "insert.date": ["ctrl+c ."],
};

export const PRESET_TABLES: Record<KeymapPreset, PresetTable> = {
  vscode: VSCODE,
  sublime: SUBLIME,
  jetbrains: JETBRAINS,
  emacs: EMACS,
  vim: VIM,
};

/**
 * Sequences shared on purpose by two commands of a preset. The resolver tries
 * the candidates in order (editor-scoped first while the editor has focus)
 * until one handles the key.
 */
export const SHARED_SEQUENCES: { preset: KeymapPreset; key: string; commands: string[] }[] = [
  { preset: "vscode", key: "mod+b", commands: ["format.bold", "view.toggleSidebar"] },
  { preset: "vim", key: "mod+b", commands: ["format.bold", "view.toggleSidebar"] },
];

/** Sequences of a preset value for a platform. */
export function valueFor(value: PresetValue | undefined, platform: Platform): string[] {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  return value[platform] ?? value.default;
}

/** command id -> default sequences of a preset on a platform. */
export function presetDefaults(preset: KeymapPreset, platform: Platform): Map<string, string[]> {
  const table = PRESET_TABLES[preset] ?? VSCODE;
  const map = new Map<string, string[]>();
  for (const [command, value] of Object.entries(table)) map.set(command, valueFor(value, platform));
  return map;
}
