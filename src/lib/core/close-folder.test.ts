import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { platform } from "../platform";
import { registerDialogHost, type AskOptions, type DialogHost } from "./dialogs";
import { documents } from "./documents.svelte";
import { defaultSettings, settings } from "./settings.svelte";
import { workspace } from "./workspace.svelte";

/** Answers the unsaved-changes questions in order and records what was asked. */
function answerWith(answers: string[]): AskOptions[] {
  const asked: AskOptions[] = [];
  const host: DialogHost = {
    ask: async (options) => {
      asked.push(options);
      return answers.shift() ?? null;
    },
    promptText: async () => null,
    notify: () => {},
  };
  registerDialogHost(host);
  return asked;
}

const names = () => documents.list.map((doc) => doc.name);

beforeEach(async () => {
  settings.value = structuredClone(defaultSettings);
  await platform().createDir("/cf/project/docs");
  await platform().createDir("/cf/elsewhere");
  await platform().writeTextFile("/cf/project/a.md", "one\ntwo\nthree\n");
  await platform().writeTextFile("/cf/project/docs/b.md", "b\n");
  await platform().writeTextFile("/cf/project/c.md", "c\r\nd\r\n");
  await platform().writeTextFile("/cf/elsewhere/out.md", "out\n");
  expect(await workspace.openFolder("/cf/project")).toBe(true);
});

afterEach(async () => {
  for (const doc of [...documents.list]) await documents.close(doc.id, { force: true });
  await workspace.closeFolder();
});

describe("closing a folder", () => {
  it("closes the documents of the folder and keeps the others", async () => {
    await documents.open("/cf/project/a.md");
    await documents.open("/cf/project/docs/b.md");
    await documents.open("/cf/elsewhere/out.md");
    documents.create("draft");
    const asked = answerWith([]);

    expect(await workspace.closeFolder()).toBe(true);
    expect(workspace.folder).toBeNull();
    expect(names()).toEqual(["out.md", expect.stringMatching(/^Untitled/)]);
    expect(asked).toHaveLength(0);
  });

  it("asks about each unsaved document, then saves or discards", async () => {
    const a = (await documents.open("/cf/project/a.md"))!;
    const b = (await documents.open("/cf/project/docs/b.md"))!;
    documents.setText(a.id, "one\nTWO\nthree\n");
    documents.setText(b.id, "changed b\n");
    const asked = answerWith(["save", "discard"]);

    expect(await workspace.closeFolder()).toBe(true);
    expect(asked.map((o) => o.message)).toEqual([expect.stringContaining("a.md"), expect.stringContaining("b.md")]);
    expect(await platform().readTextFile("/cf/project/a.md")).toBe("one\nTWO\nthree\n");
    expect(await platform().readTextFile("/cf/project/docs/b.md")).toBe("b\n");
    expect(names()).toEqual([]);
    expect(workspace.folder).toBeNull();
  });

  it("leaves the folder and every tab open when one question is cancelled", async () => {
    const a = (await documents.open("/cf/project/a.md"))!;
    const b = (await documents.open("/cf/project/docs/b.md"))!;
    await documents.open("/cf/project/c.md");
    documents.setText(a.id, "discard me\n");
    documents.setText(b.id, "changed b\n");
    documents.setActive(a.id);
    answerWith(["discard", "cancel"]);

    expect(await workspace.closeFolder()).toBe(false);
    expect(workspace.folder).toBe("/cf/project");
    expect(names()).toEqual(["a.md", "b.md", "c.md"]);
    // The discarded changes are still there: nothing was thrown away.
    expect(documents.getText(a.id)).toBe("discard me\n");
    expect(documents.byId(a.id)!.dirty).toBe(true);
    expect(documents.activeId).toBe(a.id);
  });

  it("offers the changes compared with the file on disk, whatever its line endings", async () => {
    const c = (await documents.open("/cf/project/c.md"))!;
    documents.setText(c.id, "c\nD\n");
    const asked = answerWith(["cancel"]);

    await workspace.closeFolder();
    const diff = await asked[0].changes!.load();
    expect(diff).toMatchObject({ added: 1, removed: 1 });
    expect(diff.hunks.flat().filter((l) => l.kind !== "same").map((l) => `${l.kind} ${l.text}`)).toEqual(["del d", "add D"]);
  });

  it("shows every line as added when the file no longer exists", async () => {
    const a = (await documents.open("/cf/project/a.md"))!;
    documents.setText(a.id, "x\ny");
    await platform().remove("/cf/project/a.md");
    expect(await documents.unsavedChanges(a.id)).toMatchObject({ added: 2, removed: 0 });
  });
});
