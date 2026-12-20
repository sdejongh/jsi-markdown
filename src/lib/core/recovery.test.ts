import { flushSync } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { platform, setPlatform } from "../platform";
import type { Platform } from "../platform";
import { registerDialogHost, type ToastKind } from "./dialogs";
import { documents } from "./documents.svelte";
import { BACKUP_INTERVAL_MS, parseBackup, restoreBackups, shutdownRecovery, startRecovery, type BackupRecord } from "./recovery.svelte";
import { defaultSettings, settings } from "./settings.svelte";

const original = platform();
let stop: (() => void) | null = null;
let toasts: { kind: ToastKind; message: string }[] = [];

const record = (fields: Partial<BackupRecord> = {}): BackupRecord => ({
  v: 1,
  path: null,
  name: "Untitled-7",
  eol: "\n",
  text: "recovered\n",
  savedAt: 1000,
  ...fields,
});

async function backups(): Promise<BackupRecord[]> {
  return (await platform().listBackups()).map((entry) => parseBackup(entry.json)!);
}

/** Run the effects, then let the throttle fire and the queued operations finish. */
async function settle(ms = BACKUP_INTERVAL_MS): Promise<void> {
  flushSync();
  await vi.advanceTimersByTimeAsync(ms);
  await shutdownRecoveryQueueIdle();
}

/** Wait for the queued backup operations without stopping anything. */
async function shutdownRecoveryQueueIdle(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve();
  await vi.advanceTimersByTimeAsync(0);
}

beforeEach(async () => {
  vi.useFakeTimers();
  settings.value = structuredClone(defaultSettings);
  toasts = [];
  registerDialogHost({
    ask: async () => null,
    promptText: async () => null,
    notify: (kind, message) => void toasts.push({ kind, message }),
  });
  await platform().clearBackups();
  await platform().createDir("/rec");
});

afterEach(async () => {
  stop?.();
  stop = null;
  setPlatform(original);
  for (const doc of [...documents.list]) await documents.close(doc.id, { force: true });
  await platform().clearBackups();
  vi.useRealTimers();
});

describe("parseBackup", () => {
  it("accepts a valid record", () => {
    const value = record({ path: "/a.md", eol: "\r\n" });
    expect(parseBackup(JSON.stringify(value))).toEqual(value);
  });

  it("rejects invalid JSON, another version and wrong types", () => {
    expect(parseBackup("{")).toBeNull();
    expect(parseBackup("null")).toBeNull();
    expect(parseBackup("[]")).toBeNull();
    expect(parseBackup(JSON.stringify({ ...record(), v: 2 }))).toBeNull();
    expect(parseBackup(JSON.stringify({ ...record(), path: 3 }))).toBeNull();
    expect(parseBackup(JSON.stringify({ ...record(), name: "" }))).toBeNull();
    expect(parseBackup(JSON.stringify({ ...record(), eol: "\r" }))).toBeNull();
    expect(parseBackup(JSON.stringify({ ...record(), text: null }))).toBeNull();
    expect(parseBackup(JSON.stringify({ ...record(), savedAt: "now" }))).toBeNull();
  });
});

describe("keeping backups", () => {
  it("backs up a dirty document after the delay and removes it after a save", async () => {
    await platform().writeTextFile("/rec/a.md", "a\n");
    const doc = (await documents.open("/rec/a.md"))!;
    stop = startRecovery();
    documents.setText(doc.id, "a changed\n");
    flushSync();
    await vi.advanceTimersByTimeAsync(BACKUP_INTERVAL_MS / 2);
    expect(await backups()).toHaveLength(0);
    await settle(BACKUP_INTERVAL_MS / 2);
    expect(await backups()).toMatchObject([{ path: "/rec/a.md", name: "a.md", text: "a changed\n" }]);

    expect(await documents.save(doc.id)).toBe(true);
    await settle();
    expect(await backups()).toHaveLength(0);
  });

  it("is not pushed back by continuous typing", async () => {
    const doc = documents.create("");
    stop = startRecovery();
    for (let i = 1; i <= 5; i++) {
      documents.setText(doc.id, `typing ${i}`);
      flushSync();
      await vi.advanceTimersByTimeAsync(BACKUP_INTERVAL_MS / 4);
    }
    await shutdownRecoveryQueueIdle();
    expect((await backups())[0]?.text).toMatch(/^typing [45]$/);
  });

  it("removes the backup when a dirty document is closed without saving", async () => {
    const doc = documents.create("");
    stop = startRecovery();
    documents.setText(doc.id, "draft");
    await settle();
    expect(await backups()).toHaveLength(1);
    await documents.close(doc.id, { force: true });
    await settle();
    expect(await backups()).toHaveLength(0);
  });

  it("never lets an in-flight write resurrect a removed backup", async () => {
    let release: () => void = () => {};
    const writeBackup = vi.fn(async (id: string, json: string) => {
      await new Promise<void>((resolve) => (release = resolve));
      await original.writeBackup(id, json);
    });
    setPlatform({ ...original, writeBackup } as Platform);
    const doc = documents.create("");
    stop = startRecovery();
    documents.setText(doc.id, "draft");
    await settle();
    expect(writeBackup).toHaveBeenCalledTimes(1);

    await documents.close(doc.id, { force: true });
    await settle();
    release();
    await settle();
    expect(await backups()).toHaveLength(0);
  });

  it("leaves no backup after a clean shutdown", async () => {
    const a = documents.create("");
    const b = documents.create("");
    stop = startRecovery();
    documents.setText(a.id, "one");
    await settle();
    documents.setText(b.id, "two"); // still waiting for its throttle
    flushSync();
    await shutdownRecovery();
    await vi.advanceTimersByTimeAsync(BACKUP_INTERVAL_MS * 2);
    expect(await backups()).toHaveLength(0);
  });

  it("writes nothing and clears existing backups when the setting is off, then resumes", async () => {
    await platform().writeBackup("old", JSON.stringify(record()));
    settings.value.workspace.recoverUnsaved = false;
    const doc = documents.create("");
    stop = startRecovery();
    documents.setText(doc.id, "draft");
    await settle();
    expect(await backups()).toHaveLength(0);

    settings.value.workspace.recoverUnsaved = true;
    await settle();
    expect(await backups()).toMatchObject([{ text: "draft" }]);

    settings.value.workspace.recoverUnsaved = false;
    await settle();
    expect(await backups()).toHaveLength(0);
  });
});

describe("restoring backups", () => {
  it("restores an untitled document and does not reuse its number", async () => {
    await platform().writeBackup("u1", JSON.stringify(record({ name: "Untitled-7", text: "lost\r\nwork" })));
    await restoreBackups();
    const doc = documents.byId(documents.activeId)!;
    expect(doc).toMatchObject({ path: null, name: "Untitled-7", dirty: true });
    expect(documents.getText(doc.id)).toBe("lost\nwork");
    expect(toasts).toMatchObject([{ kind: "info", message: expect.stringContaining("Untitled-7") }]);
    expect(documents.create().name).not.toBe("Untitled-7");
    expect(documents.list.at(-1)!.name).toMatch(/-([89]|\d{2,})$/);
  });

  it("restores the text of a file that exists with different content", async () => {
    await platform().writeTextFile("/rec/b.md", "disk\r\n");
    await platform().writeBackup("b1", JSON.stringify(record({ path: "/rec/b.md", name: "b.md", text: "mine\n", eol: "\r\n" })));
    await restoreBackups();
    const doc = documents.byPath("/rec/b.md")!;
    expect(doc).toMatchObject({ dirty: true, eol: "\r\n", externallyModified: false });
    expect(documents.getText(doc.id)).toBe("mine\n");
    expect(await backups()).toHaveLength(1);
  });

  it("flags a file modified on disk after the backup", async () => {
    await platform().writeTextFile("/rec/c.md", "newer\n");
    setPlatform({ ...original, stat: async (path: string) => ({ ...(await original.stat(path)), modifiedMs: 5000 }) } as Platform);
    await platform().writeBackup("c1", JSON.stringify(record({ path: "/rec/c.md", name: "c.md", text: "older\n" })));
    await restoreBackups();
    expect(documents.byPath("/rec/c.md")).toMatchObject({ dirty: true, externallyModified: true });
  });

  it("drops a backup equal to the file on disk", async () => {
    await platform().writeTextFile("/rec/d.md", "same\r\n");
    await platform().writeBackup("d1", JSON.stringify(record({ path: "/rec/d.md", name: "d.md", text: "same\n" })));
    await restoreBackups();
    expect(documents.byPath("/rec/d.md")).toBeNull();
    expect(await backups()).toHaveLength(0);
    expect(toasts).toHaveLength(0);
  });

  it("keeps the path of a file that no longer exists", async () => {
    await platform().writeBackup("e1", JSON.stringify(record({ path: "/rec/gone.md", name: "gone.md", text: "keep\n" })));
    await restoreBackups();
    expect(documents.byPath("/rec/gone.md")).toMatchObject({ name: "gone.md", dirty: true });
    expect(toasts.filter((toast) => toast.kind === "error")).toHaveLength(0);
  });

  it("watches a recovered file once saving has recreated it", async () => {
    const watch = vi.spyOn(platform(), "watch");
    try {
      await platform().writeBackup("e2", JSON.stringify(record({ path: "/rec/back.md", name: "back.md", text: "keep\n" })));
      await restoreBackups();
      const doc = documents.byPath("/rec/back.md")!;
      expect(watch).not.toHaveBeenCalled();
      expect(await documents.save(doc.id)).toBe(true);
      expect(watch).toHaveBeenCalledTimes(1);
      expect(watch.mock.calls[0][0]).toBe("/rec/back.md");
      expect(await platform().readTextFile("/rec/back.md")).toBe("keep\n");
      // A later save does not start a second watcher.
      documents.setText(doc.id, "keep more\n");
      expect(await documents.save(doc.id)).toBe(true);
      expect(watch).toHaveBeenCalledTimes(1);
    } finally {
      watch.mockRestore();
    }
  });

  it("removes a corrupt backup without throwing", async () => {
    await platform().writeBackup("bad", "{not json");
    await platform().writeBackup("good", JSON.stringify(record({ name: "Untitled-2" })));
    await expect(restoreBackups()).resolves.toBeUndefined();
    expect((await platform().listBackups()).map((entry) => entry.id)).toEqual(["good"]);
    expect(documents.list).toHaveLength(1);
  });

  it("restores nothing and clears the backups when the setting is off", async () => {
    settings.value.workspace.recoverUnsaved = false;
    await platform().writeBackup("u1", JSON.stringify(record()));
    await restoreBackups();
    expect(documents.list).toHaveLength(0);
    expect(await backups()).toHaveLength(0);
  });

  it("does not rewrite a restored document until it changes, and removes it after a save", async () => {
    await platform().writeBackup("r1", JSON.stringify(record({ path: "/rec/r.md", name: "r.md", text: "x\n" })));
    await restoreBackups();
    const writeBackup = vi.fn(original.writeBackup);
    setPlatform({ ...original, writeBackup } as Platform);
    stop = startRecovery();
    await settle();
    expect(writeBackup).not.toHaveBeenCalled();

    const doc = documents.byPath("/rec/r.md")!;
    expect(await documents.save(doc.id)).toBe(true);
    await settle();
    expect(await original.readTextFile("/rec/r.md")).toBe("x\n");
    expect(await backups()).toHaveLength(0);
  });
});
