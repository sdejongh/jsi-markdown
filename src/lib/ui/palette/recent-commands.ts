/**
 * Recently used palette commands, kept in localStorage (UI-only state that
 * does not belong in the persisted settings schema).
 */
const KEY = "jsi-markdown.ui.recentCommands";
const MAX = 12;

export function recentCommands(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

export function rememberCommand(id: string): void {
  try {
    const list = [id, ...recentCommands().filter((other) => other !== id)].slice(0, MAX);
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // storage unavailable: recents are a convenience only
  }
}
