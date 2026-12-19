import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { executeCommand, getCommand, isCommandEnabled } from "../core/commands.svelte";
import { registerDialogHost, type DialogHost } from "../core/dialogs";
import { documents } from "../core/documents.svelte";
import { settings } from "../core/settings.svelte";
import { allKeys, setLocale, t } from "../i18n/index.svelte";
import { exportActiveWithDialog, exportDocument, exportMarkdown, listExportFormats, registerExportCommands } from "./index";
import { resetFormatCache } from "./formats";
import { pandocReader, stripTocMarkers } from "./pandoc";
import { installFakePlatform, SAMPLE_MD, stubMermaid, type FakePlatform } from "./test-utils";

let platform: FakePlatform;
const toasts: { kind: string; message: string; detail?: string }[] = [];
const host: DialogHost = {
  ask: async () => null,
  promptText: async () => null,
  notify: (kind, message, detail) => void toasts.push({ kind, message, detail }),
};

beforeEach(() => {
  setLocale("en");
  toasts.length = 0;
  registerDialogHost(host);
  resetFormatCache();
  stubMermaid();
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const doc of [...documents.list]) documents.list.splice(documents.list.indexOf(doc), 1);
  documents.activeId = null;
});

describe("format listing", () => {
  it("lists the five native formats without Pandoc", async () => {
    installFakePlatform({ pandoc: null });
    const formats = await listExportFormats();
    expect(formats.map((f) => f.id)).toEqual(["html", "pdf", "docx", "odt", "epub"]);
    expect(formats.every((f) => f.kind === "native")).toBe(true);
    expect(formats.map((f) => f.extension)).toEqual(["html", "pdf", "docx", "odt", "epub"]);
  });

  it("adds Pandoc writers when Pandoc is installed, and caches the probe", async () => {
    platform = installFakePlatform({ pandoc: "3.7.0.2" });
    const probe = vi.spyOn(platform, "pandocVersion");
    const formats = await listExportFormats();
    await listExportFormats();
    expect(probe).toHaveBeenCalledTimes(1);
    const pandoc = formats.filter((f) => f.kind === "pandoc");
    expect(pandoc.map((f) => f.id)).toEqual([
      "pandoc:latex", "pandoc:typst", "pandoc:rst", "pandoc:asciidoc", "pandoc:mediawiki",
      "pandoc:org", "pandoc:textile", "pandoc:rtf", "pandoc:plain", "pandoc:ipynb",
    ]);
    expect(pandoc.find((f) => f.id === "pandoc:latex")?.extension).toBe("tex");
    expect(pandoc.find((f) => f.id === "pandoc:asciidoc")?.extension).toBe("adoc");
    expect(pandoc.find((f) => f.id === "pandoc:mediawiki")?.extension).toBe("wiki");
    expect(pandoc.find((f) => f.id === "pandoc:plain")?.extension).toBe("txt");
    expect(pandoc.every((f) => f.label && !f.label.startsWith("export."))).toBe(true);
  });

  it("hides writers an old Pandoc does not have, and survives a failing probe", async () => {
    installFakePlatform({ pandoc: "2.9.2" });
    expect((await listExportFormats()).some((f) => f.id === "pandoc:typst")).toBe(false);
    resetFormatCache();
    platform = installFakePlatform();
    vi.spyOn(platform, "pandocVersion").mockRejectedValue(new Error("spawn failed"));
    expect(await listExportFormats()).toHaveLength(5);
  });

  it("localises the labels", async () => {
    installFakePlatform({ pandoc: "3.7" });
    setLocale("fr");
    const labels = (await listExportFormats()).map((f) => f.label);
    expect(labels).toContain("Texte brut");
    expect(labels).toContain("Livre numérique EPUB");
  });
});

describe("exportMarkdown routing", () => {
  const src = { markdown: SAMPLE_MD, baseDir: "/docs", name: "notes" };

  it("writes PDF through the native backend, with merged page options and print CSS", async () => {
    platform = installFakePlatform();
    settings.value.export.pdf.pageSize = "A4";
    await exportMarkdown(src, "pdf", "/out/a.pdf", { theme: "dracula", pdf: { pageSize: "Letter", landscape: true } });
    expect(platform.printed).toHaveLength(1);
    const { html, path, options } = platform.printed[0];
    expect(path).toBe("/out/a.pdf");
    expect(options).toMatchObject({ pageSize: "Letter", landscape: true, marginTop: settings.value.export.pdf.marginTop });
    expect(html).toContain(".markdown-body{max-width:none;margin:0;padding:0}");
    expect(html).toContain("background:#282a36");
    expect(html).not.toMatch(/@page\s*\{[^}]*(size|margin)/);
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toContain("katex-mathml"); // print output has no hidden MathML copy
    expect(platform.files.has("/out/a.pdf")).toBe(false);
  });

  it("always embeds images for PDF (printed from a temporary location)", async () => {
    platform = installFakePlatform({ files: { "/docs/pixel.png": Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) } });
    await exportMarkdown(src, "pdf", "/out/a.pdf", { embedImages: false });
    expect(platform.printed[0].html).not.toContain('src="pixel.png"');
  });

  it("calls Pandoc with the GFM reader, the resource path and standalone output", async () => {
    platform = installFakePlatform({ pandoc: "3.7.0.2" });
    await exportMarkdown(src, "pandoc:latex", "/out/a.tex");
    expect(platform.converted).toEqual([
      {
        input: SAMPLE_MD,
        from: "gfm+footnotes+tex_math_dollars+yaml_metadata_block+task_lists+alerts",
        to: "latex",
        output: "/out/a.tex",
        resourcePath: "/docs",
        standalone: true,
        extraArgs: [],
      },
    ]);
    expect(pandocReader("2.19")).toBe("gfm+footnotes+tex_math_dollars+yaml_metadata_block+task_lists");
  });

  it("explains a missing Pandoc, an unknown format and an empty output path", async () => {
    installFakePlatform({ pandoc: null });
    await expect(exportMarkdown(src, "pandoc:latex", "/out/a.tex")).rejects.toThrow(/Pandoc is not installed/);
    await expect(exportMarkdown(src, "pandoc:../evil" as never, "/out/a.tex")).rejects.toThrow(/not available/);
    await expect(exportMarkdown(src, "html", "  ")).rejects.toThrow(/No output file/);
  });

  it("reports stub exporters (DOCX/ODT) as a readable sentence", async () => {
    installFakePlatform();
    await expect(exportMarkdown(src, "docx", "/out/a.docx")).rejects.toThrow("Word (DOCX) export is not available in this build.");
    await expect(exportMarkdown(src, "odt", "/out/a.odt")).rejects.toThrow(/OpenDocument Text \(ODT\) export is not available/);
  });

  it("turns write failures into readable sentences", async () => {
    platform = installFakePlatform();
    vi.spyOn(platform, "writeTextFile").mockRejectedValue("Permission denied (os error 13)");
    await expect(exportMarkdown(src, "html", "/ro/a.html")).rejects.toThrow("Cannot write a.html: Permission denied (os error 13)");
  });

  it("leaves no stray rendering element in the page", async () => {
    installFakePlatform();
    await exportMarkdown(src, "html", "/out/a.html");
    await exportMarkdown(src, "epub", "/out/a.epub");
    await expect(exportMarkdown(src, "pandoc:rst", "/out/a.rst")).rejects.toThrow();
    expect(document.body.querySelectorAll(".markdown-body")).toHaveLength(0);
  });

  it("runs concurrent exports independently", async () => {
    platform = installFakePlatform();
    await Promise.all([
      exportMarkdown(src, "html", "/out/1.html", { theme: "dracula" }),
      exportMarkdown(src, "html", "/out/2.html", { theme: "academic" }),
      exportMarkdown(src, "epub", "/out/3.epub"),
    ]);
    expect(platform.files.get("/out/1.html")).toContain('data-scheme="dark"');
    expect(platform.files.get("/out/2.html")).toContain('data-scheme="light"');
    expect(platform.files.get("/out/3.epub")).toBeInstanceOf(Uint8Array);
  });
});

describe("documents and the save dialog", () => {
  function openDoc(path: string | null, text: string) {
    const doc = documents.create(text, path ? path.split("/").pop() : "Untitled-1");
    if (path) doc.path = path;
    documents.activeId = doc.id;
    return doc;
  }

  it("exportDocument uses the document text, folder and name", async () => {
    platform = installFakePlatform({ files: { "/docs/pixel.png": new Uint8Array() } });
    const doc = openDoc("/docs/notes.md", "# Hello\n\nWorld");
    await exportDocument(doc.id, "html", "/out/n.html");
    expect(platform.files.get("/out/n.html")).toContain("<title>Hello</title>");
    await expect(exportDocument("nope", "html", "/out/x.html")).rejects.toThrow(/no longer open/);
  });

  it("exportActiveWithDialog: success remembers the directory and shows a toast", async () => {
    platform = installFakePlatform({ savePath: "/out/report" });
    const pick = vi.spyOn(platform, "pickSavePath");
    openDoc("/docs/notes.md", "# Hello");
    const result = await exportActiveWithDialog("html");
    expect(result).toBe("/out/report.html"); // extension appended when the dialog returned none
    expect(pick).toHaveBeenCalledWith(
      expect.objectContaining({ defaultPath: "/docs/notes.html", filters: [{ name: "HTML (standalone)", extensions: ["html"] }] }),
    );
    expect(settings.value.export.lastDirectory).toBe("/out");
    expect(toasts.at(-1)).toMatchObject({ kind: "success", message: "Exported report.html", detail: "/out/report.html" });
    expect(platform.files.has("/out/report.html")).toBe(true);
  });

  it("uses the remembered directory for unsaved documents", async () => {
    platform = installFakePlatform({ savePath: null });
    const pick = vi.spyOn(platform, "pickSavePath");
    settings.value.export.lastDirectory = "/last";
    openDoc(null, "# x");
    await exportActiveWithDialog("epub");
    expect(pick).toHaveBeenCalledWith(expect.objectContaining({ defaultPath: "/last/Untitled-1.epub" }));
  });

  it("cancel writes nothing and shows nothing", async () => {
    platform = installFakePlatform({ savePath: null });
    openDoc("/docs/notes.md", "# Hello");
    expect(await exportActiveWithDialog("html")).toBeNull();
    expect(toasts).toEqual([]);
    expect([...platform.files.keys()]).toEqual([]);
  });

  it("failure shows an error toast with the reason and resolves to null", async () => {
    installFakePlatform({ savePath: "/out/a.docx" });
    openDoc("/docs/notes.md", "# Hello");
    expect(await exportActiveWithDialog("docx")).toBeNull();
    expect(toasts.at(-1)).toMatchObject({
      kind: "error",
      message: "Word (DOCX) export failed",
      detail: "Word (DOCX) export is not available in this build.",
    });
  });

  it("does nothing without an active document", async () => {
    installFakePlatform({ savePath: "/out/a.html" });
    expect(await exportActiveWithDialog("html")).toBeNull();
  });
});

describe("commands and i18n", () => {
  it("registers the five export commands, enabled only with a document", () => {
    installFakePlatform({ savePath: null });
    const off = registerExportCommands();
    for (const format of ["html", "pdf", "docx", "odt", "epub"]) {
      const command = getCommand(`export.${format}`)!;
      expect(command.category).toBe("export");
      expect(command.title).toBe(`export.cmd.export.${format}`);
      expect(t(command.title)).not.toBe(command.title);
      expect(isCommandEnabled(`export.${format}`)).toBe(false);
    }
    const doc = documents.create("# x", "x.md");
    documents.activeId = doc.id;
    expect(isCommandEnabled("export.html")).toBe(true);
    off();
    expect(getCommand("export.html")).toBeUndefined();
  });

  it("runs the dialog flow from the command", async () => {
    platform = installFakePlatform({ savePath: "/out/c.html" });
    const off = registerExportCommands();
    const doc = documents.create("# x", "x.md");
    documents.activeId = doc.id;
    await executeCommand("export.html");
    expect(platform.files.has("/out/c.html")).toBe(true);
    off();
  });

  it("has identical English and French key sets in the export namespace", () => {
    const keys = (locale: "en" | "fr") => allKeys(locale).filter((k) => k.startsWith("export.")).sort();
    expect(keys("fr")).toEqual(keys("en"));
    expect(keys("en").length).toBeGreaterThan(20);
    setLocale("fr");
    expect(t("export.cmd.export.pdf")).toBe("Exporter en PDF…");
    expect(t("export.format.plain")).not.toBe(t("export.format.html"));
  });
});

describe("stripTocMarkers", () => {
  it("removes marker lines outside fenced code and reports them", () => {
    const source = "# A\n\n[TOC]\n\ntext\n\n```md\n[TOC]\n```\n\n[[toc]]\n";
    expect(stripTocMarkers(source)).toEqual({ markdown: "# A\n\n\ntext\n\n```md\n[TOC]\n```\n\n", hadToc: true });
    expect(stripTocMarkers("plain [TOC] inline")).toEqual({ markdown: "plain [TOC] inline", hadToc: false });
  });
});
