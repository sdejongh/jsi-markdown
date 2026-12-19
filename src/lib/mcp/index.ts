/**
 * Frontend side of the embedded MCP server. CONTRACT - keep these exports.
 *
 * The MCP server itself runs in Rust (`src-tauri/src/mcp`). Tools that need
 * the application state are forwarded to the webview as bridge requests
 * (`platform().onMcpRequest`), handled here using the core stores, the editor
 * bridge, the command registry and the export module.
 */
import type { McpStatus } from "../core/types";

export interface McpClientSnippet {
  /** Client name, e.g. "Claude Code", "Claude Desktop", "Generic (HTTP)". */
  client: string;
  /** What to do with the snippet (i18n key). */
  hint: string;
  /** "shell" for a command line, "json" for a config file fragment. */
  language: "shell" | "json";
  code: string;
}

/**
 * Start handling bridge requests and keep the server in sync with
 * `settings.value.mcp` (start/stop/restart; generates the token on first
 * enable). Returns a dispose function.
 */
export function initMcp(): () => void {
  return () => {};
}

/** Current server status. Reactive. */
export function mcpStatus(): McpStatus {
  return { running: false, port: null, url: null, error: null };
}

/** Ready-to-paste configuration for common MCP clients, for the current URL and token. */
export function mcpClientSnippets(): McpClientSnippet[] {
  return [];
}

/** Replace the bearer token with a new random one (restarts the server when running). */
export function regenerateMcpToken(): void {}
