/**
 * Editor module (CodeMirror 6). CONTRACT - keep these exports and signatures.
 *
 * - `Editor` is a Svelte component without props. It shows the active document
 *   (`documents.active`) in ONE CodeMirror view, swapping a per-document
 *   `EditorState` so undo history, selection and scroll survive tab switches.
 *   It reads `settings.value.layout.viewMode` ("source" and "split" = plain
 *   highlighted source, "live" = source + the `livePreview()` extension) and
 *   `settings.value.editor.*`, and registers the `EditorBridge`.
 * - `registerEditorCommands()` registers the `edit.*`, `format.*`, `insert.*`
 *   and `editor.*` commands in the command registry.
 */
export { default as Editor } from "./Editor.svelte";
export { registerEditorCommands } from "./commands";
