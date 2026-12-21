/**
 * CONTRACT: ids of the commands registered by the editor module.
 *
 * The editor module must register every id below (title i18n key:
 * `editor.cmd.<id>`); the keymaps module binds keys to them in its presets.
 * Basic caret movement, selection extension, deletion and Enter/Tab handling
 * are NOT commands: they are handled by CodeMirror's standard keymap and are
 * identical in every (non-modal) preset.
 */

/** Editing commands. Scope `editor` unless noted. */
export const EDIT_COMMANDS = [
  "edit.undo",
  "edit.redo",
  "edit.selectAll",
  "edit.find", // global scope: opens the search panel of the active editor
  "edit.replace", // global scope
  "edit.findNext",
  "edit.findPrevious",
  "edit.goToLine", // global scope
  "edit.selectLine",
  "edit.selectNextOccurrence",
  "edit.selectAllOccurrences",
  "edit.expandSelection",
  "edit.shrinkSelection",
  "edit.addCursorAbove",
  "edit.addCursorBelow",
  "edit.moveLineUp",
  "edit.moveLineDown",
  "edit.copyLineUp",
  "edit.copyLineDown",
  "edit.deleteLine",
  "edit.insertLineBelow",
  "edit.insertLineAbove",
  "edit.joinLines",
  "edit.indent",
  "edit.outdent",
  "edit.toggleComment",
  "edit.transformUppercase",
  "edit.transformLowercase",
  "edit.fold",
  "edit.unfold",
  "edit.foldAll",
  "edit.unfoldAll",
  "edit.toggleWordWrap", // global scope: toggles settings.value.editor.wordWrap
] as const;

/** Markdown formatting commands (toggle on the selection / current line). Scope `editor`. */
export const FORMAT_COMMANDS = [
  "format.bold",
  "format.italic",
  "format.strikethrough",
  "format.inlineCode",
  "format.link",
  "format.heading1",
  "format.heading2",
  "format.heading3",
  "format.heading4",
  "format.heading5",
  "format.heading6",
  "format.paragraph",
  "format.headingIncrease",
  "format.headingDecrease",
  "format.blockquote",
  "format.bulletList",
  "format.orderedList",
  "format.taskList",
  "format.toggleTask",
  "format.codeBlock",
  "format.formatTable",
  "format.clear",
] as const;

/** Insertion commands. Scope `editor`. */
export const INSERT_COMMANDS = [
  "insert.image",
  "insert.table",
  "insert.horizontalRule",
  "insert.mathInline",
  "insert.mathBlock",
  "insert.footnote",
  "insert.callout",
  "insert.mermaid",
  "insert.toc",
  "insert.date",
] as const;

export const EDITOR_COMMAND_IDS = [...EDIT_COMMANDS, ...FORMAT_COMMANDS, ...INSERT_COMMANDS] as const;

export type EditorCommandId = (typeof EDITOR_COMMAND_IDS)[number];

/**
 * Commands registered by the core (`core/app-commands.ts`), listed here so the
 * keymaps presets can reference every bindable id from one place.
 */
export const CORE_COMMAND_IDS = [
  "file.new",
  "file.open",
  "file.openFolder",
  "file.closeFolder",
  "file.save",
  "file.saveAs",
  "file.saveAll",
  "file.close",
  "file.closeOthers",
  "file.closeAll",
  "file.reopenClosed",
  "file.reload",
  "file.reveal",
  "view.mode.source",
  "view.mode.split",
  "view.mode.live",
  "view.mode.preview",
  "view.cycleMode",
  "view.toggleSidebar",
  "view.showFiles",
  "view.showOutline",
  "view.collapseOutline",
  "view.expandOutline",
  "view.showSearch",
  "view.toggleStatusBar",
  "view.toggleToolbar",
  "view.toggleZen",
  "view.nextTab",
  "view.previousTab",
  "view.zoomIn",
  "view.zoomOut",
  "view.zoomReset",
  "view.toggleTheme",
  "app.commandPalette",
  "app.quickOpen",
  "app.settings",
  "app.keybindings",
  "app.about",
  "app.quit",
  "app.mcp.toggle",
  "export.dialog",
  "export.html",
  "export.pdf",
  "export.docx",
  "export.odt",
  "export.epub",
] as const;
