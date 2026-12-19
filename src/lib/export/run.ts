/** Export orchestration (lazy-loaded by `index.ts`). */
import { notify } from "../core/dialogs";
import { documents } from "../core/documents.svelte";
import { basename, dirname, extname, joinPath, stripExt } from "../core/paths";
import { settings } from "../core/settings.svelte";
import type { ExportFormat } from "../core/types";
import { t } from "../i18n/index.svelte";
import { platform } from "../platform";
import { buildContext } from "./context";
import { listFormats, pandocVersion, pandocWriterOf } from "./formats";
import type { ExportFormatInfo, ExportOptions, ExportSource } from "./index";
import type { ExportContext } from "./types";

/** Turn anything thrown into a short human readable sentence (never a stack trace). */
export function describeError(error: unknown): string {
  const raw = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const message = raw.trim().split("\n")[0]?.trim() ?? "";
  return message || t("export.error.unknown");
}

function formatName(format: ExportFormat): string {
  const key = format.startsWith("pandoc:") ? `export.format.${format.slice(7)}` : `export.format.${format}`;
  const label = t(key);
  return label === key ? format : label;
}

async function writeOutput(context: ExportContext, format: ExportFormat, outputPath: string): Promise<void> {
  switch (format) {
    case "html": {
      const { buildHtml } = await import("./html");
      const embedImages = context.options.embedImages ?? settings.value.export.embedImages;
      const html = await buildHtml(context, { embedImages, outputPath, target: "html" });
      await write(() => platform().writeTextFile(outputPath, html), outputPath);
      return;
    }
    case "pdf": {
      const { exportPdf } = await import("./pdf");
      await exportPdf(context, outputPath);
      return;
    }
    case "epub": {
      const { exportEpub } = await import("./epub");
      const bytes = await exportEpub(context);
      await write(() => platform().writeBinaryFile(outputPath, bytes), outputPath);
      return;
    }
    case "docx": {
      const { exportDocx } = await import("./docx");
      const bytes = await exportDocx(context);
      await write(() => platform().writeBinaryFile(outputPath, bytes), outputPath);
      return;
    }
    case "odt": {
      const { exportOdt } = await import("./odt");
      const bytes = await exportOdt(context);
      await write(() => platform().writeBinaryFile(outputPath, bytes), outputPath);
      return;
    }
    default: {
      const writer = pandocWriterOf(format);
      if (!writer || !/^[a-z0-9_+-]+$/i.test(writer)) throw new Error(t("export.error.unknownFormat", { format }));
      if ((await pandocVersion()) === null) throw new Error(t("export.error.noPandoc"));
      const { exportPandoc } = await import("./pandoc");
      await exportPandoc(context, writer, outputPath);
    }
  }
}

async function write(action: () => Promise<void>, path: string): Promise<void> {
  try {
    await action();
  } catch (error) {
    throw new Error(t("export.error.write", { name: basename(path), reason: describeError(error) }));
  }
}

export async function runExport(
  source: ExportSource,
  format: ExportFormat,
  outputPath: string,
  options: ExportOptions = {},
): Promise<void> {
  if (!outputPath.trim()) throw new Error(t("export.error.noOutput"));
  try {
    const context = await buildContext(source, options);
    await writeOutput(context, format, outputPath);
  } catch (error) {
    const reason = describeError(error);
    if (reason === "not implemented") {
      throw new Error(t("export.error.unavailable", { format: formatName(format) }));
    }
    throw new Error(reason);
  }
}

export async function runExportDocument(
  docId: string,
  format: ExportFormat,
  outputPath: string,
  options?: ExportOptions,
): Promise<void> {
  const doc = documents.byId(docId);
  if (!doc) throw new Error(t("export.error.noDocument"));
  await runExport(
    { markdown: documents.getText(doc.id), baseDir: doc.path ? dirname(doc.path) : null, name: stripExt(doc.name) },
    format,
    outputPath,
    options,
  );
}

export async function runExportWithDialog(format: ExportFormat, options?: ExportOptions): Promise<string | null> {
  const doc = documents.active;
  if (!doc) return null;
  let info: ExportFormatInfo | undefined;
  try {
    info = (await listFormats()).find((f) => f.id === format);
  } catch {
    info = undefined;
  }
  if (!info) {
    notify("error", t("export.failed", { format: formatName(format) }), t("export.error.unknownFormat", { format }));
    return null;
  }
  const directory = doc.path ? dirname(doc.path) : (settings.value.export.lastDirectory ?? settings.value.workspace.folder);
  const fileName = `${stripExt(doc.name)}.${info.extension}`;
  let target: string | null;
  try {
    target = await platform().pickSavePath({
      title: t("export.saveTitle", { format: info.label }),
      defaultPath: directory ? joinPath(directory, fileName) : fileName,
      filters: [{ name: info.label, extensions: [info.extension] }],
    });
  } catch (error) {
    notify("error", t("export.failed", { format: info.label }), describeError(error));
    return null;
  }
  if (!target) return null;
  if (!extname(target)) target = `${target}.${info.extension}`;
  try {
    await runExportDocument(doc.id, format, target, options);
  } catch (error) {
    notify("error", t("export.failed", { format: info.label }), describeError(error));
    return null;
  }
  settings.value.export.lastDirectory = dirname(target);
  notify("success", t("export.done", { name: basename(target) }), target);
  return target;
}
