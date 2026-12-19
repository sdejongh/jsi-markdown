/**
 * Bounded listing of the files of the opened folder, for quick open.
 * Walks breadth-first with `platform().readDir`, skipping hidden and
 * dependency/build folders, and caches the result for a short while.
 */
import { platform } from "../../platform";

const SKIPPED_DIRS = new Set([
  "node_modules",
  "bower_components",
  "vendor",
  "target",
  "dist",
  "build",
  "out",
  "__pycache__",
  "venv",
  ".venv",
]);
const MAX_FILES = 8000;
const MAX_DEPTH = 12;
const CACHE_MS = 20_000;

let cache: { root: string; at: number; files: string[] } | null = null;

export function shouldSkipDir(name: string): boolean {
  return name.startsWith(".") || SKIPPED_DIRS.has(name);
}

export async function listWorkspaceFiles(root: string): Promise<string[]> {
  if (cache && cache.root === root && performance.now() - cache.at < CACHE_MS) return cache.files;
  const files: string[] = [];
  let level: string[] = [root];
  for (let depth = 0; depth <= MAX_DEPTH && level.length && files.length < MAX_FILES; depth++) {
    const next: string[] = [];
    for (const dir of level) {
      let entries;
      try {
        entries = await platform().readDir(dir);
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (entry.isDir) {
          if (!shouldSkipDir(entry.name)) next.push(entry.path);
        } else if (!entry.name.startsWith(".")) {
          files.push(entry.path);
          if (files.length >= MAX_FILES) break;
        }
      }
      if (files.length >= MAX_FILES) break;
    }
    level = next;
  }
  cache = { root, at: performance.now(), files };
  return files;
}

export function invalidateWorkspaceFiles(): void {
  cache = null;
}
