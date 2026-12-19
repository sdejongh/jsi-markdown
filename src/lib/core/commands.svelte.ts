/**
 * The command registry: the single dispatch point of the application.
 *
 * Menus, toolbar buttons, the command palette, key bindings (every keymap
 * preset and user override) and MCP tools all go through `executeCommand`.
 * A feature that can be triggered by the user MUST be a registered command.
 */

export type CommandCategory =
  | "file"
  | "edit"
  | "format"
  | "insert"
  | "view"
  | "navigate"
  | "export"
  | "app";

export interface Command {
  /** Stable, dot-separated id, e.g. `file.save`, `format.bold`. */
  id: string;
  /** i18n key of the human readable title (resolved with `t()` at display time). */
  title: string;
  category: CommandCategory;
  /** Return `false` to signal "not handled" (lets the key event fall through). */
  run: (args?: unknown) => unknown;
  /** When present and returning false, the command is skipped/greyed out. */
  enabled?: () => boolean;
  /** Hidden commands are bindable and callable but not listed in the palette. */
  hidden?: boolean;
  /**
   * `editor` commands only react to key bindings while the editor has focus.
   * Default: `global`.
   */
  scope?: "global" | "editor";
}

const registry = new Map<string, Command>();
let revision = $state(0);

/** Register commands. Returns a function that unregisters them. */
export function registerCommands(commands: Command[]): () => void {
  for (const command of commands) {
    if (registry.has(command.id)) {
      console.warn(`[commands] overriding already registered command "${command.id}"`);
    }
    registry.set(command.id, command);
  }
  revision++;
  return () => {
    for (const command of commands) {
      if (registry.get(command.id) === command) registry.delete(command.id);
    }
    revision++;
  };
}

export function getCommand(id: string): Command | undefined {
  return registry.get(id);
}

/** All registered commands. Reactive: re-evaluates when the registry changes. */
export function listCommands(): Command[] {
  void revision;
  return [...registry.values()];
}

export function isCommandEnabled(id: string): boolean {
  const command = registry.get(id);
  if (!command) return false;
  return command.enabled ? command.enabled() : true;
}

/**
 * Run a command by id. Resolves to `true` when the command ran and handled the
 * request, `false` when it is unknown, disabled, or returned `false`.
 */
export async function executeCommand(id: string, args?: unknown): Promise<boolean> {
  const command = registry.get(id);
  if (!command) {
    console.warn(`[commands] unknown command "${id}"`);
    return false;
  }
  if (command.enabled && !command.enabled()) return false;
  try {
    const result = await command.run(args);
    return result !== false;
  } catch (error) {
    console.error(`[commands] "${id}" failed`, error);
    throw error;
  }
}

/**
 * Synchronous variant for key handlers, which must decide immediately whether
 * to call `preventDefault()`. Returns `false` when the command is unknown,
 * disabled, or synchronously returned `false`.
 */
export function executeCommandSync(id: string, args?: unknown): boolean {
  const command = registry.get(id);
  if (!command) return false;
  if (command.enabled && !command.enabled()) return false;
  const result = command.run(args);
  if (result instanceof Promise) {
    result.catch((error) => console.error(`[commands] "${id}" failed`, error));
    return true;
  }
  return result !== false;
}
