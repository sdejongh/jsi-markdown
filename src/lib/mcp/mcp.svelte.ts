/**
 * Webview side of the MCP server: answers bridge requests and keeps the Rust
 * server in sync with `settings.value.mcp`.
 */
import { untrack } from "svelte";
import { settings } from "../core/settings.svelte";
import type { McpBridgeRequest, McpStatus } from "../core/types";
import { t } from "../i18n/index.svelte";
import { platform } from "../platform";
import { createHandlers, type BridgeHandler } from "./handlers";
import { isPlainObject } from "./params";
import { buildSnippets, type McpClientSnippet } from "./snippets";

const STOPPED: McpStatus = { running: false, port: null, url: null, error: null };
/** Wait this long after the last settings change before (re)starting (typing a port). */
const APPLY_DELAY_MS = 500;
export const MIN_PORT = 1024;
export const MAX_PORT = 65535;

let status = $state<McpStatus>({ ...STOPPED });

/** 256-bit random token, hex encoded. */
export function generateToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Route a bridge request to its handler. Rejections are sent back as errors. */
export async function dispatch(handlers: Record<string, BridgeHandler>, request: McpBridgeRequest): Promise<unknown> {
  const handler = Object.hasOwn(handlers, request.method) ? handlers[request.method] : undefined;
  if (!handler) throw new Error(`Unknown bridge method "${request.method}".`);
  const params = request.params ?? {};
  if (!isPlainObject(params)) throw new Error("Tool arguments must be a JSON object.");
  return handler(params);
}

interface Desired {
  enabled: boolean;
  port: number;
  token: string;
}

export function initMcp(): () => void {
  const host = platform();
  const handlers = createHandlers();
  let disposed = false;
  let unlisten: (() => void) | null = null;
  const listening = host
    .onMcpRequest((request) => dispatch(handlers, request))
    .then((stop) => {
      if (disposed) stop();
      else unlisten = stop;
    })
    .catch((error) => console.error("[mcp] cannot listen for bridge requests", error));

  void host
    .mcpStatus()
    .then((current) => (status = current))
    .catch(() => {});

  // Start/stop/restart, one operation at a time, always converging to the latest settings.
  let latest: Desired | null = null;
  let applied: string | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let queue: Promise<void> = Promise.resolve();

  const apply = async () => {
    const desired = latest;
    if (!desired || disposed) return;
    const key = JSON.stringify(desired);
    if (key === applied) return;
    applied = key;
    try {
      if (!desired.enabled) {
        status = status.running ? await host.mcpStop() : { ...status, error: null };
        return;
      }
      if (!Number.isInteger(desired.port) || desired.port < MIN_PORT || desired.port > MAX_PORT) {
        if (status.running) await host.mcpStop();
        status = { ...STOPPED, error: t("mcp.error.port", { port: String(desired.port), min: MIN_PORT, max: MAX_PORT }) };
        return;
      }
      await listening; // never start before requests can be answered
      status = await host.mcpStart(desired.port, desired.token);
    } catch (error) {
      applied = null;
      status = { ...STOPPED, error: error instanceof Error ? error.message : String(error) };
    }
  };

  let first = true;
  const stopEffect = $effect.root(() => {
    $effect(() => {
      const { enabled, port, token } = settings.value.mcp;
      if (enabled && !token) {
        // First enable: create the token; the effect runs again with it.
        untrack(() => (settings.value.mcp.token = generateToken()));
        return;
      }
      latest = { enabled, port, token };
      if (timer) clearTimeout(timer);
      const delay = first ? 0 : APPLY_DELAY_MS;
      first = false;
      timer = setTimeout(() => {
        timer = null;
        queue = queue.then(apply);
      }, delay);
    });
  });

  return () => {
    disposed = true;
    if (timer) clearTimeout(timer);
    stopEffect();
    unlisten?.();
  };
}

/** Current server status. Reactive. */
export function mcpStatus(): McpStatus {
  return status;
}

function hostPlatform(): "windows" | "posix" {
  return /windows/i.test(globalThis.navigator?.userAgent ?? "") ? "windows" : "posix";
}

/** Ready-to-paste configuration for common MCP clients, for the current URL and token. */
export function mcpClientSnippets(): McpClientSnippet[] {
  const { port, token } = settings.value.mcp;
  if (!token) return [];
  return buildSnippets({
    url: status.url ?? `http://127.0.0.1:${port}/mcp`,
    token,
    executablePath: status.executablePath ?? null,
    platform: hostPlatform(),
  });
}

/** Replace the bearer token with a new random one (restarts the server when running). */
export function regenerateMcpToken(): void {
  settings.value.mcp.token = generateToken();
}
