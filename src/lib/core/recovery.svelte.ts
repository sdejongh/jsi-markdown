/**
 * Crash recovery of unsaved documents.
 *
 * While a document has unsaved changes, a copy of it is kept by the host
 * (`platform().writeBackup`). The copy is removed as soon as the document is
 * saved, reloaded, closed, or discarded on a normal exit (`shutdownRecovery()`).
 * Copies that are still there at the next launch were left by an unexpected exit:
 * `restoreBackups()` reopens them as modified documents.
 *
 * Everything is driven from the document state (`dirty`, `version`), not from
 * events: `document:saved` can fire while a document is still dirty, and a reload
 * clears `dirty` without any event.
 */
import { untrack } from "svelte";
import { t } from "../i18n/index.svelte";
import { platform } from "../platform";
import { notify } from "./dialogs";
import { documents, type Doc } from "./documents.svelte";
import { settings } from "./settings.svelte";

/** The JSON stored for each backup. */
export interface BackupRecord {
  v: 1;
  /** Absolute path, or null for a document never saved. */
  path: string | null;
  name: string;
  eol: "\n" | "\r\n";
  /** Text with "\n" line endings. */
  text: string;
  /** `Date.now()` when the backup was written. */
  savedAt: number;
}

/** Minimum delay between two backups of the same document, in milliseconds. */
export const BACKUP_INTERVAL_MS = 1000;

/** Parse a stored backup. Returns null for invalid JSON, another version or wrong field types. */
export function parseBackup(json: string): BackupRecord | null {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (record.v !== 1) return null;
  if (record.path !== null && (typeof record.path !== "string" || record.path === "")) return null;
  if (typeof record.name !== "string" || record.name === "") return null;
  if (record.eol !== "\n" && record.eol !== "\r\n") return null;
  if (typeof record.text !== "string") return null;
  if (typeof record.savedAt !== "number" || !Number.isFinite(record.savedAt)) return null;
  return {
    v: 1,
    path: record.path as string | null,
    name: record.name,
    eol: record.eol,
    text: record.text,
    savedAt: record.savedAt,
  };
}

function newBackupId(): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  if (uuid) return uuid;
  return Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
}

/** What was last backed up for a document: changes to any of these trigger a new write. */
function signature(doc: Doc): string {
  return `${doc.version}\u0000${doc.path ?? ""}\u0000${doc.name}`;
}

interface Tracked {
  /** Backup id, kept for the lifetime of the document. */
  backupId: string;
  /** `signature()` of the last backup written (or queued), null when there is none. */
  written: string | null;
  /** A backup may exist on the host and must be removed when the document is clean. */
  stored: boolean;
  timer: ReturnType<typeof setTimeout> | null;
}

/** docId -> backup state. */
const tracked = new Map<string, Tracked>();
/** Last queued operation per backup id: operations on one id never overtake each other. */
const chains = new Map<string, Promise<void>>();
/** A pending `clearBackups()`: every operation queued after it waits for it. */
let barrier: Promise<void> = Promise.resolve();
let stopped = false;
/** Whether the setting was on at the last sync (null before the first one). */
let wasEnabled: boolean | null = null;
let disposeEffect: (() => void) | null = null;

function enqueue(backupId: string, label: string, operation: () => Promise<void>): Promise<void> {
  const previous = chains.get(backupId);
  const after = previous ? Promise.all([previous, barrier]) : barrier;
  const next = after.then(operation).catch((error) => console.warn(`[recovery] cannot ${label} backup ${backupId}`, error));
  chains.set(backupId, next);
  void next.then(() => {
    if (chains.get(backupId) === next) chains.delete(backupId);
  });
  return next;
}

/** Delete every backup once all queued operations are done; later operations wait for it. */
function clearAll(): Promise<void> {
  const pending = [barrier, ...chains.values()];
  barrier = Promise.all(pending)
    .then(() => platform().clearBackups())
    .catch((error) => console.warn("[recovery] cannot clear backups", error));
  return barrier;
}

function cancelTimer(entry: Tracked): void {
  if (entry.timer !== null) clearTimeout(entry.timer);
  entry.timer = null;
}

/** The document has no unsaved changes any more (or is gone): its backup goes. */
function forget(entry: Tracked): void {
  cancelTimer(entry);
  entry.written = null;
  if (!entry.stored) return;
  entry.stored = false;
  void enqueue(entry.backupId, "remove", () => platform().removeBackup(entry.backupId));
}

function writeNow(docId: string, entry: Tracked): void {
  entry.timer = null;
  if (stopped || !settings.value.workspace.recoverUnsaved) return;
  const doc = documents.byId(docId);
  if (!doc?.dirty || tracked.get(docId) !== entry) return;
  const record: BackupRecord = {
    v: 1,
    path: doc.path,
    name: doc.name,
    eol: doc.eol,
    text: documents.getText(docId),
    savedAt: Date.now(),
  };
  entry.written = signature(doc);
  entry.stored = true;
  const json = JSON.stringify(record);
  void enqueue(entry.backupId, "write", async () => {
    if (stopped) return;
    await platform().writeBackup(entry.backupId, json);
  });
}

/** Bring the backups in line with the documents. Called by the effect, untracked. */
function sync(enabled: boolean): void {
  if (stopped) return;
  if (!enabled) {
    if (wasEnabled !== false) {
      for (const entry of tracked.values()) {
        cancelTimer(entry);
        entry.written = null;
        entry.stored = false;
      }
      void clearAll();
    }
    wasEnabled = false;
    return;
  }
  wasEnabled = true;

  const live = new Set<string>();
  for (const doc of documents.list) {
    live.add(doc.id);
    const entry = tracked.get(doc.id);
    if (!doc.dirty) {
      if (entry) forget(entry);
      continue;
    }
    const current = entry ?? { backupId: newBackupId(), written: null, stored: false, timer: null };
    if (!entry) tracked.set(doc.id, current);
    // A pending write reads the latest text when it fires: the throttle is not pushed back.
    if (current.timer !== null || current.written === signature(doc)) continue;
    current.timer = setTimeout(() => writeNow(doc.id, current), BACKUP_INTERVAL_MS);
  }
  for (const [docId, entry] of tracked) {
    if (live.has(docId)) continue;
    forget(entry);
    tracked.delete(docId);
  }
}

/**
 * Start keeping backups of unsaved documents. Returns a function that stops it and
 * resets the module (tests). Calling it again restarts from a clean state.
 */
export function startRecovery(): () => void {
  disposeEffect?.();
  stopped = false;
  wasEnabled = null;
  const dispose = $effect.root(() => {
    $effect(() => {
      const enabled = settings.value.workspace.recoverUnsaved;
      // Depend on the list and on each document's state.
      for (const doc of documents.list) void [doc.dirty, doc.version, doc.path, doc.name];
      untrack(() => sync(enabled));
    });
  });
  const stop = () => {
    dispose();
    for (const entry of tracked.values()) cancelTimer(entry);
    tracked.clear();
    if (disposeEffect === stop) disposeEffect = null;
  };
  disposeEffect = stop;
  return stop;
}

/**
 * Normal exit, once the user has answered about every unsaved document: stop
 * writing, wait for the queued operations, then delete every backup.
 */
export async function shutdownRecovery(): Promise<void> {
  if (!stopped) {
    stopped = true;
    for (const entry of tracked.values()) cancelTimer(entry);
    void clearAll();
  }
  await barrier;
}

async function readDisk(path: string): Promise<string | null> {
  try {
    return (await platform().readTextFile(path)).replace(/\r\n?/g, "\n");
  } catch {
    return null; // gone or unreadable: restored as a new file with that path
  }
}

async function removeEntry(id: string): Promise<void> {
  await enqueue(id, "remove", () => platform().removeBackup(id));
}

/**
 * Reopen the documents left by an unexpected exit as modified documents.
 * Never throws: a broken backup must not block startup.
 */
export async function restoreBackups(): Promise<void> {
  try {
    if (!settings.value.workspace.recoverUnsaved) {
      await clearAll();
      return;
    }
    const entries = await platform().listBackups();
    const valid: { id: string; record: BackupRecord }[] = [];
    for (const entry of entries) {
      const record = parseBackup(entry.json);
      if (record) valid.push({ id: entry.id, record });
      else await removeEntry(entry.id);
    }
    valid.sort((a, b) => a.record.savedAt - b.record.savedAt);

    // Two backups for one path: keep the newest.
    const byPath = new Map<string, string>();
    for (const { id, record } of valid) if (record.path) byPath.set(record.path, id);

    const restored: Doc[] = [];
    for (const { id, record } of valid) {
      try {
        if (record.path && byPath.get(record.path) !== id) {
          await removeEntry(id);
          continue;
        }
        const text = record.text.replace(/\r\n?/g, "\n");
        let fileExists = false;
        let externallyModified = false;
        if (record.path) {
          const disk = await readDisk(record.path);
          if (disk !== null) {
            if (disk === text) {
              await removeEntry(id); // nothing was lost
              continue;
            }
            fileExists = true;
            const stat = await platform().stat(record.path).catch(() => null);
            externallyModified = (stat?.modifiedMs ?? 0) > record.savedAt;
          }
        }
        // Synchronous from here: the document and its backup id are registered together.
        const doc = documents.recover({ ...record, text }, { fileExists, externallyModified });
        const previous = tracked.get(doc.id);
        if (previous && previous.backupId !== id) forget(previous);
        if (previous) cancelTimer(previous);
        tracked.set(doc.id, { backupId: id, written: signature(doc), stored: true, timer: null });
        if (!restored.includes(doc)) restored.push(doc);
      } catch (error) {
        console.warn(`[recovery] cannot restore backup ${id}`, error);
      }
    }

    if (!restored.length) return;
    documents.setActive(restored[0].id);
    const message =
      restored.length === 1
        ? t("core.recovery.restoredOne", { name: restored[0].name })
        : t("core.recovery.restoredMany", { count: restored.length });
    notify("info", message, t("core.recovery.restoredDetail"));
  } catch (error) {
    console.warn("[recovery] cannot restore backups", error);
  }
}
