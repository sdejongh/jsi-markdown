/** Expand/shrink selection: a stack of previous selections, cleared by any other selection change. */
import { selectParentSyntax } from "@codemirror/commands";
import { EditorSelection, StateEffect, StateField, type EditorState, type TransactionSpec } from "@codemirror/state";

const push = StateEffect.define<EditorSelection>();
const pop = StateEffect.define<null>();

export const selectionStack = StateField.define<readonly EditorSelection[]>({
  create: () => [],
  update(stack, tr) {
    for (const effect of tr.effects) {
      if (effect.is(push)) return [...stack, effect.value];
      if (effect.is(pop)) return stack.slice(0, -1);
    }
    return tr.selection || tr.docChanged ? [] : stack;
  },
});

/** Grow the selection to the enclosing syntax node, remembering the previous one. */
export function expandSelection(state: EditorState): TransactionSpec | null {
  let selection: EditorSelection | undefined;
  selectParentSyntax({ state, dispatch: (tr) => void (selection = tr.selection) });
  if (!selection || selection.eq(state.selection)) return null;
  return { selection, effects: push.of(state.selection), scrollIntoView: true, userEvent: "select" };
}

export function shrinkSelection(state: EditorState): TransactionSpec | null {
  const stack = state.field(selectionStack, false);
  if (!stack?.length) return null;
  return { selection: stack[stack.length - 1], effects: pop.of(null), scrollIntoView: true, userEvent: "select" };
}

