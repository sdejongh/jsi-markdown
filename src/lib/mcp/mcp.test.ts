import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../export", () => ({
  listExportFormats: vi.fn(async () => [
    { id: "html", label: "HTML", extension: "html", kind: "native" },
    { id: "pdf", label: "PDF", extension: "pdf", kind: "native" },
  ]),
  exportDocument: vi.fn(async () => {}),
}));
vi.mock("../markdown", () => ({
  extractOutline: (source: string) =>
    source.split("\n").flatMap((line, index) => {
      const match = /^(#{1,6})\s+(.*)$/.exec(line);
      return match ? [{ level: match[1].length, text: match[2], line: index, id: match[2].toLowerCase() }] : [];
    }),
}));
vi.mock("../themes", () => ({
  renderThemes: [
    { id: "github", name: "GitHub", description: "themes.github", scheme: "auto" },
    { id: "academic", name: "Academic", description: "themes.academic", scheme: "light" },
  ],
}));

import { registerCommands } from "../core/commands.svelte";
import { documents } from "../core/documents.svelte";
import { registerEditorBridge, type EditorBridge } from "../core/editor-bridge";
import { on } from "../core/events";
import { defaultSettings, settings } from "../core/settings.svelte";
import type { TextEdit } from "../core/types";
import { exportDocument } from "../export";
import { allKeys } from "../i18n/index.svelte";
import { platform } from "../platform";
import { createHandlers } from "./handlers";
import { dispatch, generateToken } from "./mcp.svelte";
import { commandRefusal } from "./policy";
import { buildSnippets, shellQuote } from "./snippets";
import tools from "./tools.json";

const handlers = createHandlers();

async function call(method: string, params: Record<string, unknown> = {}): Promise<any> {
  return dispatch(handlers, { id: "t", method, params });
}

async function callError(method: string, params: Record<string, unknown> = {}): Promise<string> {
  try {
    await call(method, params);
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error(`${method} was expected to fail`);
}

/** Minimal in-memory stand-in for the CodeMirror editor module. */
class FakeEditor implements EditorBridge {
  texts = new Map<string, string>();
  selections = new Map<string, { from: number; to: number }>();
  applied: { docId: string; edits: TextEdit[] }[] = [];

  adopt(id: string): void {
    this.texts.set(id, documents.takeInitialText(id));
    this.selections.set(id, { from: 0, to: 0 });
  }
  read(id: string) {
    return this.texts.get(id);
  }
  write(id: string, text: string) {
    this.texts.set(id, text);
    documents.markChanged(id);
  }
  applyEdits(id: string, edits: TextEdit[]) {
    this.applied.push({ docId: id, edits });
    let text = this.texts.get(id)!;
    for (const edit of [...edits].sort((a, b) => b.from - a.from)) {
      text = text.slice(0, edit.from) + edit.insert + text.slice(edit.to);
    }
    this.texts.set(id, text);
    documents.markChanged(id);
  }
  getSelection(id = documents.activeId!) {
    const selection = this.selections.get(id);
    if (!selection) return null;
    return { ...selection, text: this.texts.get(id)!.slice(selection.from, selection.to), line: 1, column: 1 };
  }
  setSelection(from: number, to = from, id = documents.activeId!) {
    this.selections.set(id, { from, to });
  }
  insertText(text: string) {
    const id = documents.activeId!;
    const { from, to } = this.selections.get(id)!;
    this.applyEdits(id, [{ from, to, insert: text }]);
  }
  revealLine() {}
  scrollToLine() {}
  getCursorInfo() {
    return null;
  }
  focus() {}
  hasFocus() {
    return false;
  }
  dispose(id: string) {
    this.texts.delete(id);
  }
}

beforeEach(() => {
  settings.value = structuredClone(defaultSettings);
});

afterEach(async () => {
  registerEditorBridge(null);
  for (const doc of [...documents.list]) await documents.close(doc.id, { force: true });
});

describe("tool catalogue", () => {
  it("has exactly one handler per tool", () => {
    const names = tools.map((tool) => tool.name).sort();
    expect(Object.keys(handlers).sort()).toEqual(names);
  });

  it("rejects unknown methods and non-object params", async () => {
    await expect(dispatch(handlers, { id: "1", method: "toString", params: {} })).rejects.toThrow(/Unknown bridge method/);
    await expect(dispatch(handlers, { id: "1", method: "list_documents", params: [] as never })).rejects.toThrow(/JSON object/);
  });

  it("has the same i18n keys in English and French", () => {
    const en = allKeys("en").filter((k) => k.startsWith("mcp."));
    const fr = allKeys("fr").filter((k) => k.startsWith("mcp."));
    expect(en.length).toBeGreaterThan(0);
    expect(fr.sort()).toEqual(en.sort());
  });
});

describe("documents through the bridge (no editor mounted)", () => {
  it("opens, reads, edits, saves and closes a document", async () => {
    await platform().writeTextFile("/mcp-test/a.md", "# Title\n\nalpha\nbeta\nalpha beta\n");
    const opened = await call("open_document", { path: "/mcp-test/a.md" });
    expect(opened).toMatchObject({ path: "/mcp-test/a.md", name: "a.md", dirty: false, active: true, lines: 6 });

    const read = await call("read_document", {});
    expect(read.$text).toBe("# Title\n\nalpha\nbeta\nalpha beta\n");
    expect(read.total_lines).toBe(6);
    const range = await call("read_document", { start_line: 3, end_line: 4, line_numbers: true });
    expect(range.$text).toBe("3\talpha\n4\tbeta");

    expect(await callError("edit_document", { edits: [{ old_text: "alpha", new_text: "A" }] })).toMatch(/occurs 2 times/);
    expect(await callError("edit_document", { edits: [{ old_text: "# Title", new_text: "# T" }, { old_text: "missing", new_text: "" }] })).toMatch(
      /edits\[1\].*not found/,
    );
    expect(documents.getText(opened.id)).toContain("# Title"); // atomic: nothing applied

    const edited = await call("edit_document", {
      edits: [
        { old_text: "alpha\nbeta", new_text: "first\r\nsecond" },
        { old_text: "alpha", new_text: "gamma", replace_all: true },
      ],
    });
    expect(edited.replacements).toEqual([1, 1]);
    expect(documents.getText(opened.id)).toBe("# Title\n\nfirst\nsecond\ngamma beta\n");
    expect(documents.byId(opened.id)!.dirty).toBe(true);

    await call("replace_lines", { start_line: 3, end_line: 4, text: "only" });
    expect(documents.getText(opened.id)).toBe("# Title\n\nonly\ngamma beta\n");
    await call("replace_lines", { start_line: 2, end_line: 2, text: "" });
    expect(documents.getText(opened.id)).toBe("# Title\nonly\ngamma beta\n");

    await call("insert_text", { text: "> top\n", position: "start" });
    await call("insert_text", { text: "inserted\n", position: { line: 3 } });
    await call("insert_text", { text: "tail", position: "end" });
    expect(documents.getText(opened.id)).toBe("> top\n# Title\ninserted\nonly\ngamma beta\ntail");
    await call("insert_text", { text: "last", position: { line: 7 } });
    expect(documents.getText(opened.id)).toBe("> top\n# Title\ninserted\nonly\ngamma beta\ntail\nlast");
    expect(await callError("insert_text", { text: "x" })).toMatch(/no cursor/);

    expect(await callError("close_document", {})).toMatch(/unsaved changes/);
    const saved = await call("save_document", {});
    expect(saved.dirty).toBe(false);
    expect(await platform().readTextFile("/mcp-test/a.md")).toBe("> top\n# Title\ninserted\nonly\ngamma beta\ntail\nlast");

    await call("write_document", { content: "changed" });
    await call("close_document", { unsaved: "discard" });
    expect(documents.byId(opened.id)).toBeNull();
    expect(await platform().readTextFile("/mcp-test/a.md")).not.toBe("changed");
  });

  it("creates and saves an untitled document without dialogs", async () => {
    const doc = await call("new_document", { content: "hello", name: "Draft" });
    expect(doc).toMatchObject({ name: "Draft", path: null, active: true });
    await call("write_document", { content: "hello world" });
    expect(await callError("save_document", {})).toMatch(/untitled: pass "path"/);
    expect(await callError("close_document", { unsaved: "save" })).toMatch(/never saved/);
    expect(await callError("save_document", { path: "relative.md" })).toMatch(/absolute/);
    expect(await callError("save_document", { path: "/no-such-folder/x.md" })).toMatch(/does not exist/);
    await platform().createDir("/mcp-test/out");
    const saved = await call("save_document", { path: "/mcp-test/out/draft.md" });
    expect(saved).toMatchObject({ path: "/mcp-test/out/draft.md", name: "draft.md", dirty: false });
    expect(await platform().readTextFile("/mcp-test/out/draft.md")).toBe("hello world");
    await call("close_document", {});
  });

  it("reports precise errors", async () => {
    expect(await callError("read_document", {})).toMatch(/No document is open/);
    const doc = await call("new_document", { content: "a\nb" });
    expect(await callError("read_document", { document_id: "doc-999" })).toMatch(/No open document with id "doc-999".*doc-/);
    expect(await callError("read_document", { start_line: 5 })).toMatch(/has 2 lines/);
    expect(await callError("read_document", { start_line: 0 })).toMatch(/at least 1/);
    expect(await callError("read_document", { start_line: "1" })).toMatch(/must be an integer/);
    expect(await callError("read_document", { documentId: doc.id })).toMatch(/Unknown parameter "documentId"/);
    expect(await callError("open_document", { path: "/nope/missing.md" })).toMatch(/File not found/);
    expect(await callError("open_document", { path: "/demo" })).toMatch(/use open_folder/);
    expect(await callError("new_document", { name: "a/b" })).toMatch(/not a path/);
    expect(await callError("replace_lines", { start_line: 2, end_line: 1, text: "" })).toMatch(/before/);
    expect(await callError("set_view_mode", { mode: "wysiwyg" })).toMatch(/one of/);
  });

  it("searches and outlines", async () => {
    await call("new_document", { content: "# One\ntext Foo foo\n## Two\n```\n# not a heading\n```" });
    const outline = await call("get_outline", {});
    expect(outline[0]).toEqual({ level: 1, text: "One", line: 1, anchor: "one" });
    const plain = await call("search_document", { query: "foo" });
    expect(plain.total).toBe(2);
    expect(plain.matches[0]).toMatchObject({ line: 2, column: 6, text: "Foo" });
    const exact = await call("search_document", { query: "foo", case_sensitive: true });
    expect(exact.total).toBe(1);
    const regex = await call("search_document", { query: "^#+", regex: true, max_results: 1 });
    expect(regex).toMatchObject({ total: 3, truncated: true });
    const empty = await call("search_document", { query: "x*", regex: true });
    expect(empty.total).toBeGreaterThan(0); // zero-length matches terminate
    expect(await callError("search_document", { query: "(", regex: true })).toMatch(/Invalid regular expression/);
  });
});

describe("documents owned by the editor", () => {
  it("applies each tool call as one editor change and uses the selection", async () => {
    const editor = new FakeEditor();
    registerEditorBridge(editor);
    const doc = await call("new_document", { content: "line one\nline two\nline three" });
    editor.adopt(doc.id);

    await call("edit_document", { edits: [{ old_text: "two", new_text: "2" }, { old_text: "three", new_text: "3" }] });
    expect(editor.applied).toHaveLength(1);
    expect(editor.applied[0].edits).toEqual([{ from: 14, to: 28, insert: "2\nline 3" }]);
    expect(editor.texts.get(doc.id)).toBe("line one\nline 2\nline 3");
    expect(documents.byId(doc.id)!.dirty).toBe(true);

    await call("set_selection", { start_line: 2, start_column: 6, end_line: 2, end_column: 7 });
    const selection = await call("get_selection", {});
    expect(selection).toMatchObject({ text: "2", start: { line: 2, column: 6 }, end: { line: 2, column: 7 }, empty: false });
    await call("insert_text", { text: "two" });
    expect(editor.texts.get(doc.id)).toBe("line one\nline two\nline 3");

    // go_to_line also asks the preview to follow (reading mode), with a 0-based line.
    const reveals: { docId: string; line: number }[] = [];
    const offReveal = on("preview:reveal", (payload) => reveals.push(payload));
    await call("go_to_line", { line: 3 });
    offReveal();
    expect(editor.selections.get(doc.id)).toEqual({ from: 18, to: 18 });
    expect(reveals).toEqual([{ docId: doc.id, line: 2 }]);
    expect(await callError("set_selection", { start_line: 1, start_column: 99 })).toMatch(/maximum column 9/);

    editor.applied = [];
    await call("write_document", { content: "line one\nline TWO\nline 3" });
    expect(editor.applied[0].edits).toEqual([{ from: 14, to: 17, insert: "TWO" }]);
  });
});

describe("view, themes, export", () => {
  it("changes view mode and themes", async () => {
    await call("set_view_mode", { mode: "live" });
    expect(settings.value.layout.viewMode).toBe("live");
    await call("set_render_theme", { theme: "academic" });
    expect(settings.value.preview.theme).toBe("academic");
    expect(await callError("set_render_theme", { theme: "nope" })).toMatch(/github, "academic"|"github"/);
    await call("set_ui_theme", { theme: "dark" });
    expect(settings.value.appearance.theme).toBe("dark");
    const themes = await call("list_render_themes", {});
    expect(themes.find((th: { id: string }) => th.id === "academic").active).toBe(true);
    const state = await call("get_app_state", {});
    expect(state).toMatchObject({ view_mode: "live", render_theme: "academic", ui_theme: { setting: "dark" } });
  });

  it("exports with mapped options", async () => {
    const doc = await call("new_document", { content: "# Export me" });
    await platform().createDir("/mcp-test/exports");
    const result = await call("export_document", {
      format: "pdf",
      output_path: "/mcp-test/exports/out.pdf",
      options: { theme: "github", pdf: { page_size: "Letter", landscape: true, margin_top: 10 } },
    });
    expect(result).toEqual({ document_id: doc.id, format: "pdf", output_path: "/mcp-test/exports/out.pdf" });
    expect(exportDocument).toHaveBeenCalledWith(doc.id, "pdf", "/mcp-test/exports/out.pdf", {
      theme: "github",
      pdf: { pageSize: "Letter", landscape: true, marginTop: 10 },
    });
    expect(await callError("export_document", { format: "rtf", output_path: "/mcp-test/exports/x.rtf" })).toMatch(/Available: html, pdf/);
    expect(await callError("export_document", { format: "pdf", output_path: "/mcp-test/exports/x.pdf", options: { pdf: { margin_top: 500 } } })).toMatch(
      /at most 100/,
    );
    vi.mocked(exportDocument).mockRejectedValueOnce(new Error("disk full"));
    expect(await callError("export_document", { format: "html", output_path: "/mcp-test/exports/x.html" })).toMatch(/Export failed: disk full/);
  });
});

describe("workspace", () => {
  it("opens a folder, lists and searches files", async () => {
    expect(await callError("list_workspace_files", {})).toMatch(/No workspace folder/);
    await call("open_folder", { path: "/demo" });
    const flat = await call("list_workspace_files", {});
    expect(flat.entries.map((e: { name: string }) => e.name)).toContain("README.md");
    const deep = await call("list_workspace_files", { recursive: true, markdown_only: true });
    expect(deep.entries.every((e: { is_dir: boolean }) => !e.is_dir)).toBe(true);
    expect(deep.entries.map((e: { path: string }) => e.path)).toContain("/demo/notes/todo.md");
    const limited = await call("list_workspace_files", { recursive: true, max_entries: 1 });
    expect(limited).toMatchObject({ truncated: true });
    const found = await call("search_workspace", { query: "Ship it" });
    expect(found.total).toBe(1);
    expect(found.results[0]).toMatchObject({ path: "/demo/notes/todo.md", matches: [{ line: 4, column: 7 }] });
  });
});

describe("commands", () => {
  it("runs allowed commands and refuses unsafe ones", async () => {
    let ran = 0;
    const dispose = registerCommands([
      { id: "test.mcp.run", title: "x", category: "app", run: () => void ran++ },
      { id: "test.mcp.off", title: "x", category: "app", enabled: () => false, run: () => {} },
      { id: "test.mcp.noop", title: "x", category: "app", run: () => false },
      { id: "app.quit", title: "x", category: "app", run: () => {} },
      { id: "file.close", title: "x", category: "file", run: () => {} },
      { id: "test.mcp.prompt", title: "x", category: "app", run: () => new Promise(() => {}) },
    ]);
    try {
      expect(await call("run_command", { id: "test.mcp.run" })).toMatchObject({ ran: "test.mcp.run" });
      expect(ran).toBe(1);
      expect(await callError("run_command", { id: "nope" })).toMatch(/Unknown command/);
      expect(await callError("run_command", { id: "test.mcp.off" })).toMatch(/disabled/);
      expect(await callError("run_command", { id: "test.mcp.noop" })).toMatch(/did not apply/);
      expect(await callError("run_command", { id: "app.quit" })).toMatch(/not allowed/);
      const quick = createHandlers({ commandTimeoutMs: 20 });
      await expect(dispatch(quick, { id: "q", method: "run_command", params: { id: "test.mcp.prompt" } })).rejects.toThrow(
        /still running.*dialog/,
      );
      await call("new_document", { content: "x" });
      await call("write_document", { content: "dirty" });
      expect(await callError("run_command", { id: "file.close" })).toMatch(/unsaved changes/);
      const listed = await call("list_commands", { category: "app" });
      expect(listed.find((c: { id: string }) => c.id === "app.quit")).toMatchObject({ allowed: false });
      expect(listed.find((c: { id: string }) => c.id === "test.mcp.off")).toMatchObject({ enabled: false, allowed: true });
    } finally {
      dispose();
    }
  });

  it("applies conditional rules", () => {
    const untitled = { id: "d1", path: null, name: "U", dirty: true, version: 1, eol: "\n" as const, externallyModified: false };
    const saved = { ...untitled, id: "d2", path: "/a.md", dirty: false };
    expect(commandRefusal("export.pdf")).toMatch(/export_document/);
    expect(commandRefusal("export.dialog")).toBeNull();
    expect(commandRefusal("file.save", { active: untitled, list: [untitled] })).toMatch(/untitled/);
    expect(commandRefusal("file.save", { active: saved, list: [saved] })).toBeNull();
    expect(commandRefusal("file.saveAll", { active: saved, list: [saved, untitled] })).toMatch(/untitled/);
    expect(commandRefusal("file.closeOthers", { active: untitled, list: [untitled, saved] })).toBeNull();
    expect(commandRefusal("file.closeAll", { active: saved, list: [untitled, saved] })).toMatch(/unsaved/);
    expect(commandRefusal("file.closeFolder", { active: saved, list: [untitled, saved] })).toMatch(/unsaved/);
    expect(commandRefusal("file.closeFolder", { active: saved, list: [saved] })).toBeNull();
  });
});

describe("settings", () => {
  it("never exposes or changes the mcp section", async () => {
    settings.value.mcp.token = "secret-token";
    const current = await call("get_settings", {});
    expect(current.mcp).toBeUndefined();
    expect(JSON.stringify(current)).not.toContain("secret-token");
    expect(await callError("update_settings", { patch: { mcp: { enabled: false } } })).toMatch(/cannot be read or changed/);
    expect(settings.value.mcp.token).toBe("secret-token");
  });

  it("validates and applies patches", async () => {
    const updated = await call("update_settings", { patch: { editor: { fontSize: 18 }, markdown: { mermaid: false }, keybindings: { overrides: { "file.save": ["mod+shift+s"] } } } });
    expect(updated.editor.fontSize).toBe(18);
    expect(settings.value.editor.fontSize).toBe(18);
    expect(settings.value.editor.tabSize).toBe(defaultSettings.editor.tabSize);
    expect(settings.value.markdown.mermaid).toBe(false);
    expect(settings.value.keybindings.overrides["file.save"]).toEqual(["mod+shift+s"]);
    expect(await callError("update_settings", { patch: { editor: { fontSize: "big" } } })).toMatch(/must be a number/);
    expect(await callError("update_settings", { patch: { editor: { fontSize: 500 } } })).toMatch(/between 6 and 72/);
    expect(await callError("update_settings", { patch: { editor: { fontsize: 12 } } })).toMatch(/Unknown setting "editor.fontsize"/);
    expect(await callError("update_settings", { patch: { layout: { viewMode: "wysiwyg" } } })).toMatch(/one of/);
    expect(await callError("update_settings", { patch: { preview: { theme: "nope" } } })).toMatch(/Unknown render theme/);
    expect(await callError("update_settings", { patch: { export: { theme: 3 } } })).toMatch(/string or null/);
    expect(await callError("update_settings", { patch: "x" })).toMatch(/must be an object/);
    await call("update_settings", { patch: { export: { theme: null } } });
    expect(settings.value.export.theme).toBeNull();
  });
});

describe("tokens and snippets", () => {
  it("generates 256-bit hex tokens", () => {
    const token = generateToken();
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(generateToken()).not.toBe(token);
  });

  it("builds client configurations", () => {
    const snippets = buildSnippets({
      url: "http://127.0.0.1:7723/mcp",
      token: "abc",
      executablePath: "/opt/JSI Markdown/jsi-markdown",
      platform: "posix",
    });
    expect(snippets.map((s) => s.client)).toEqual(["Claude Code", "Generic (HTTP)", "Claude Desktop / stdio", "Claude Code (stdio)"]);
    expect(snippets[0].code).toBe(
      "claude mcp add --transport http jsi-markdown http://127.0.0.1:7723/mcp --header 'Authorization: Bearer abc'",
    );
    expect(JSON.parse(snippets[1].code)).toEqual({
      mcpServers: { "jsi-markdown": { type: "http", url: "http://127.0.0.1:7723/mcp", headers: { Authorization: "Bearer abc" } } },
    });
    expect(JSON.parse(snippets[2].code).mcpServers["jsi-markdown"]).toEqual({ command: "/opt/JSI Markdown/jsi-markdown", args: ["--mcp-stdio"] });
    expect(snippets[3].code).toBe("claude mcp add --transport stdio jsi-markdown -- '/opt/JSI Markdown/jsi-markdown' --mcp-stdio");
    for (const snippet of snippets) expect(allKeys("en")).toContain(snippet.hint);
    expect(shellQuote("C:\\Program Files\\JSI\\jsi.exe", "windows")).toBe('"C:\\Program Files\\JSI\\jsi.exe"');
    expect(buildSnippets({ url: "u", token: "t", executablePath: null, platform: "posix" })).toHaveLength(2);
  });
});
