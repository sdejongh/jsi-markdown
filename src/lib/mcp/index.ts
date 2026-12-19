/**
 * Frontend side of the embedded MCP server. CONTRACT - keep these exports.
 *
 * The MCP server itself runs in Rust (`src-tauri/src/mcp`). Tools that need
 * the application state are forwarded to the webview as bridge requests
 * (`platform().onMcpRequest`), handled here using the core stores, the editor
 * bridge, the command registry and the export module.
 *
 * - `tools.json`: the tool catalogue (names, descriptions, JSON schemas),
 *   embedded by the Rust server; every tool has a handler in `handlers.ts`.
 * - `policy.ts`: what an agent may not do (blocking/quitting commands, the
 *   `mcp` settings section) and settings validation.
 *
 * Exports:
 * - `initMcp()`: start handling bridge requests and keep the server in sync
 *   with `settings.value.mcp` (start/stop/restart; generates the token on
 *   first enable). Returns a dispose function.
 * - `mcpStatus()`: current server status. Reactive.
 * - `mcpClientSnippets()`: ready-to-paste configuration for common MCP clients.
 * - `regenerateMcpToken()`: replace the bearer token (restarts the server when running).
 */
export type { McpClientSnippet } from "./snippets";
export { initMcp, mcpClientSnippets, mcpStatus, regenerateMcpToken } from "./mcp.svelte";
