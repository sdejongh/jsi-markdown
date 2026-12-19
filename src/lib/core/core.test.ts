import { describe, expect, it } from "vitest";
import { executeCommand, listCommands, registerCommands } from "./commands.svelte";
import { documents } from "./documents.svelte";
import { basename, dirname, extname, joinPath, resolvePath } from "./paths";
import { defaultSettings, mergeSettings } from "./settings.svelte";
import { allKeys, setLocale, t } from "../i18n/index.svelte";

describe("paths", () => {
  it("handles posix and windows separators", () => {
    expect(basename("/a/b/c.md")).toBe("c.md");
    expect(basename("C:\\a\\b.md")).toBe("b.md");
    expect(dirname("/a/b/c.md")).toBe("/a/b");
    expect(dirname("C:\\a\\b.md")).toBe("C:\\a");
    expect(extname("/a/b/C.MD")).toBe(".md");
    expect(joinPath("/a/b", "c.md")).toBe("/a/b/c.md");
    expect(joinPath("C:\\a", "c.md")).toBe("C:\\a\\c.md");
    expect(resolvePath("/a/b", "../img/x.png")).toBe("/a/img/x.png");
  });
});

describe("settings", () => {
  it("merges stored values over defaults and drops invalid ones", () => {
    const merged = mergeSettings(defaultSettings, {
      editor: { fontSize: 18, tabSize: "four" },
      keybindings: { preset: "vim", overrides: { "file.save": ["mod+s"] } },
      unknown: true,
    });
    expect(merged.editor.fontSize).toBe(18);
    expect(merged.editor.tabSize).toBe(defaultSettings.editor.tabSize);
    expect(merged.keybindings.preset).toBe("vim");
    expect(merged.keybindings.overrides["file.save"]).toEqual(["mod+s"]);
    expect("unknown" in merged).toBe(false);
  });
});

describe("commands", () => {
  it("registers, runs and unregisters", async () => {
    let ran = 0;
    const dispose = registerCommands([
      { id: "test.run", title: "x", category: "app", run: () => void ran++ },
      { id: "test.off", title: "x", category: "app", enabled: () => false, run: () => void ran++ },
    ]);
    expect(await executeCommand("test.run")).toBe(true);
    expect(await executeCommand("test.off")).toBe(false);
    expect(ran).toBe(1);
    dispose();
    expect(listCommands().some((c) => c.id === "test.run")).toBe(false);
  });
});

describe("documents", () => {
  it("creates, edits and closes documents", async () => {
    const doc = documents.create("hello\r\nworld");
    expect(documents.getText(doc.id)).toBe("hello\nworld");
    expect(doc.dirty).toBe(false);
    documents.setText(doc.id, "changed");
    expect(documents.byId(doc.id)!.dirty).toBe(true);
    expect(await documents.close(doc.id, { force: true })).toBe(true);
    expect(documents.byId(doc.id)).toBeNull();
  });
});

describe("i18n", () => {
  it("translates with parameters and keeps locales in sync", () => {
    setLocale("fr");
    expect(t("core.cmd.file.save")).toBe("Enregistrer");
    expect(t("core.error.open", { name: "a.md" })).toContain("a.md");
    setLocale("en");
    expect(t("core.cmd.file.save")).toBe("Save");
    expect(allKeys("fr").sort()).toEqual(allKeys("en").sort());
  });
});
