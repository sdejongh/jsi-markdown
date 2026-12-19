/** CodeMirror phrases (`EditorState.phrases`) translated through the i18n dictionary. */
import { t } from "../i18n/index.svelte";

/** CodeMirror phrase -> i18n key (namespace `editor`). */
export const PHRASE_KEYS: Record<string, string> = {
  Find: "editor.search.find",
  Replace: "editor.search.replace",
  next: "editor.search.next",
  previous: "editor.search.previous",
  all: "editor.search.all",
  "match case": "editor.search.matchCase",
  regexp: "editor.search.regexp",
  "by word": "editor.search.byWord",
  replace: "editor.search.replaceOne",
  "replace all": "editor.search.replaceAll",
  close: "editor.search.close",
  "Toggle replace": "editor.search.toggleReplace",
  "current match": "editor.search.currentMatch",
  "on line": "editor.search.onLine",
  "replaced $ matches": "editor.search.replacedMatches",
  "replaced match on line $": "editor.search.replacedMatchOnLine",
  "no results": "editor.search.noResults",
  "invalid regexp": "editor.search.invalidRegexp",
  "1 match": "editor.search.oneMatch",
  "$ matches": "editor.search.matches",
  "$+ matches": "editor.search.manyMatches",
  "$1 of $2": "editor.search.position",
  "Go to line": "editor.goToLine.title",
  go: "editor.goToLine.confirm",
  "folded code": "editor.fold.placeholder",
  unfold: "editor.fold.unfold",
  "Fold line": "editor.fold.foldLine",
  "Unfold line": "editor.fold.unfoldLine",
  "Folded lines": "editor.fold.folded",
  "Unfolded lines": "editor.fold.unfolded",
  to: "editor.fold.to",
  "Control character": "editor.controlCharacter",
  "Selection deleted": "editor.selectionDeleted",
};

/** Current translations (reactive through `t()`). */
export function translatedPhrases(): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [phrase, key] of Object.entries(PHRASE_KEYS)) result[phrase] = t(key);
  return result;
}
