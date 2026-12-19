/** Helpers to display key bindings and run commands from UI controls. */
import { executeCommand } from "../core/commands.svelte";
import { notify } from "../core/dialogs";
import { editorBridge } from "../core/editor-bridge";
import { t } from "../i18n/index.svelte";
import { formatKey, getBindingsFor } from "../keymaps";

/** Formatted primary shortcut of a command, or null. Reactive (bindings follow settings). */
export function shortcutFor(commandId: string): string | null {
  const binding = getBindingsFor(commandId)[0];
  return binding ? formatKey(binding.key) : null;
}

/** Commands that act on the editor content: give the editor focus back before running them. */
function needsEditorFocus(commandId: string): boolean {
  return /^(format|insert|edit)\./.test(commandId);
}

/**
 * Run a command from a button, menu or palette. Errors become toasts instead
 * of unhandled rejections.
 */
export function runCommand(commandId: string, args?: unknown): void {
  if (needsEditorFocus(commandId)) editorBridge()?.focus();
  executeCommand(commandId, args).catch((error) => {
    notify("error", t("ui.error.command"), error instanceof Error ? error.message : String(error));
  });
}

/** Copy text to the clipboard, with a textarea fallback for older webviews. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}
