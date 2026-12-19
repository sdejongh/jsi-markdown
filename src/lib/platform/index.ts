import { browserPlatform } from "./browser";
import type { Platform } from "./types";

export type { FileFilter, PandocRequest, Platform } from "./types";

let current: Platform = browserPlatform;

export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/** Select the platform implementation. Called once from `main.ts` before anything else. */
export async function initPlatform(): Promise<Platform> {
  if (isTauri()) {
    current = (await import("./tauri")).tauriPlatform;
  }
  return current;
}

/** The host platform. Feature modules must use this instead of `@tauri-apps/*`. */
export function platform(): Platform {
  return current;
}

/** Test helper: inject a fake platform. */
export function setPlatform(next: Platform): void {
  current = next;
}
