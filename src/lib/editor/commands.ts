/** Registry commands of the editor module (`edit.*`, `format.*`, `insert.*`). */
import {
  addCursorAbove,
  addCursorBelow,
  copyLineDown,
  copyLineUp,
  deleteLine,
  indentLess,
  indentMore,
  insertBlankLine,
  moveLineDown,
  moveLineUp,
  redo,
  selectAll,
  selectLine,
  toggleComment,
  undo,
} from "@codemirror/commands";
import { foldAll, foldCode, unfoldAll, unfoldCode } from "@codemirror/language";
import {
  findNext,
  findPrevious,
  openSearchPanel,
  searchPanelOpen,
  selectNextOccurrence,
  selectSelectionMatches,
} from "@codemirror/search";
import { EditorSelection, type EditorState, type TransactionSpec } from "@codemirror/state";
import type { Command as CmCommand, EditorView } from "@codemirror/view";
import { registerCommands, type Command, type CommandCategory } from "../core/commands.svelte";
import { promptText } from "../core/dialogs";
import { documents } from "../core/documents.svelte";
import { settings } from "../core/settings.svelte";
import { t } from "../i18n/index.svelte";
import { EDIT_COMMANDS, FORMAT_COMMANDS, INSERT_COMMANDS, type EditorCommandId } from "./command-ids";
import { editor } from "./controller";
import * as fmt from "./format";
import { searchPanelOf } from "./search-panel";
import { expandSelection, shrinkSelection } from "./selection-stack";
import { formatTable } from "./table";

type StateFormatter = (state: EditorState) => TransactionSpec | null;

/** Run a pure formatter on the active view. */
function viaState(formatter: StateFormatter): CmCommand {
  return (view) => {
    if (view.state.readOnly) return false;
    const spec = formatter(view.state);
    if (!spec) return false;
    view.dispatch({ scrollIntoView: true, ...spec });
    return true;
  };
}

function openFind(replace: boolean): CmCommand {
  return (view) => {
    view.focus();
    openSearchPanel(view);
    const panel = searchPanelOf(view);
    if (!panel) return searchPanelOpen(view.state);
    panel.showReplace(replace || panel.replaceVisible, replace);
    if (!replace) panel.focusSearch();
    return true;
  };
}

const goToLine: CmCommand = (view) => {
  const state = view.state;
  const current = state.doc.lineAt(state.selection.main.head).number;
  void promptText({
    title: t("editor.goToLine.title"),
    label: t("editor.goToLine.label", { max: state.doc.lines }),
    value: String(current),
    confirmLabel: t("editor.goToLine.confirm"),
    validate: (value) => (/^\s*\d+\s*(?:[:,]\s*\d+\s*)?$/.test(value) ? null : t("editor.goToLine.invalid")),
  }).then((answer) => {
    if (!answer) return;
    const match = /^\s*(\d+)\s*(?:[:,]\s*(\d+))?/.exec(answer);
    if (!match || editor.activeView() !== view) return;
    const doc = view.state.doc;
    const line = doc.line(Math.max(1, Math.min(Number(match[1]), doc.lines)));
    const column = match[2] ? Math.max(1, Number(match[2])) : 1;
    const pos = Math.min(line.from + column - 1, line.to);
    view.dispatch({ selection: EditorSelection.cursor(pos), scrollIntoView: true, userEvent: "select" });
    view.focus();
  });
  return true;
};

const GLOBAL_SCOPE = new Set<EditorCommandId>(["edit.find", "edit.replace", "edit.goToLine", "edit.toggleWordWrap"]);

/** CodeMirror command (or special runner) behind every editor command id. */
function implementations(): Record<EditorCommandId, CmCommand> {
  const heading = (level: number) => viaState(fmt.setHeading(level));
  return {
    "edit.undo": undo,
    "edit.redo": redo,
    "edit.selectAll": selectAll,
    "edit.find": openFind(false),
    "edit.replace": openFind(true),
    "edit.findNext": findNext,
    "edit.findPrevious": findPrevious,
    "edit.goToLine": goToLine,
    "edit.selectLine": selectLine,
    "edit.selectNextOccurrence": selectNextOccurrence,
    "edit.selectAllOccurrences": selectSelectionMatches,
    "edit.expandSelection": viaState(expandSelection),
    "edit.shrinkSelection": viaState(shrinkSelection),
    "edit.addCursorAbove": addCursorAbove,
    "edit.addCursorBelow": addCursorBelow,
    "edit.moveLineUp": moveLineUp,
    "edit.moveLineDown": moveLineDown,
    "edit.copyLineUp": copyLineUp,
    "edit.copyLineDown": copyLineDown,
    "edit.deleteLine": deleteLine,
    "edit.insertLineBelow": insertBlankLine,
    "edit.insertLineAbove": viaState(fmt.insertLineAbove),
    "edit.joinLines": viaState(fmt.joinLines),
    "edit.indent": indentMore,
    "edit.outdent": indentLess,
    "edit.toggleComment": toggleComment,
    "edit.transformUppercase": viaState(fmt.transformCase(true)),
    "edit.transformLowercase": viaState(fmt.transformCase(false)),
    "edit.fold": foldCode,
    "edit.unfold": unfoldCode,
    "edit.foldAll": foldAll,
    "edit.unfoldAll": unfoldAll,
    "edit.toggleWordWrap": () => {
      settings.value.editor.wordWrap = !settings.value.editor.wordWrap;
      return true;
    },

    "format.bold": viaState(fmt.toggleInline("bold")),
    "format.italic": viaState(fmt.toggleInline("italic")),
    "format.strikethrough": viaState(fmt.toggleInline("strikethrough")),
    "format.inlineCode": viaState(fmt.toggleInline("code")),
    "format.link": viaState(fmt.toggleLink),
    "format.heading1": heading(1),
    "format.heading2": heading(2),
    "format.heading3": heading(3),
    "format.heading4": heading(4),
    "format.heading5": heading(5),
    "format.heading6": heading(6),
    "format.paragraph": heading(0),
    "format.headingIncrease": viaState(fmt.shiftHeading(1)),
    "format.headingDecrease": viaState(fmt.shiftHeading(-1)),
    "format.blockquote": viaState(fmt.toggleBlockquote),
    "format.bulletList": viaState(fmt.toggleList("bullet")),
    "format.orderedList": viaState(fmt.toggleList("ordered")),
    "format.taskList": viaState(fmt.toggleList("task")),
    "format.toggleTask": viaState(fmt.toggleTask),
    "format.codeBlock": viaState(fmt.toggleCodeBlock),
    "format.formatTable": viaState(formatTable),
    "format.clear": viaState(fmt.clearFormatting),

    "insert.image": viaState(fmt.insertImage),
    "insert.table": (view) =>
      viaState(fmt.insertTable([1, 2, 3].map((n) => t("editor.insert.tableColumn", { n }))))(view),
    "insert.horizontalRule": viaState(fmt.insertHorizontalRule),
    "insert.mathInline": viaState(fmt.toggleInline("math")),
    "insert.mathBlock": viaState(fmt.insertMathBlock),
    "insert.footnote": viaState(fmt.insertFootnote),
    "insert.callout": viaState(fmt.insertCallout("NOTE")),
    "insert.mermaid": viaState(fmt.insertMermaid),
    "insert.toc": viaState(fmt.insertToc),
    "insert.date": (view) => viaState(fmt.insertText(fmt.isoDate()))(view),
  };
}

function categoryOf(id: string): CommandCategory {
  return id.startsWith("format.") ? "format" : id.startsWith("insert.") ? "insert" : "edit";
}

/** Commands that do not modify the document (usable on read-only states). */
const READ_ONLY_OK = /^edit\.(find|findNext|findPrevious|goToLine|select|expand|shrink|addCursor|fold|unfold|toggleWordWrap)/;

export function buildEditorCommands(): Command[] {
  const impl = implementations();
  const ids = [...EDIT_COMMANDS, ...FORMAT_COMMANDS, ...INSERT_COMMANDS];
  return ids.map((id) => {
    const run = impl[id];
    const enabled =
      id === "edit.toggleWordWrap"
        ? undefined
        : () => {
            // Reading the reactive active id lets UI that renders `enabled` update on tab changes.
            if (!documents.activeId) return false;
            const view = editor.activeView();
            return !!view && (READ_ONLY_OK.test(id) || !view.state.readOnly);
          };
    return {
      id,
      title: `editor.cmd.${id}`,
      category: categoryOf(id),
      scope: GLOBAL_SCOPE.has(id) ? "global" : "editor",
      enabled,
      run: () => {
        if (id === "edit.toggleWordWrap") return run(null as unknown as EditorView);
        const view = editor.activeView();
        if (!view) return false;
        return run(view);
      },
    } satisfies Command;
  });
}

export function registerEditorCommands(): () => void {
  return registerCommands(buildEditorCommands());
}
