/** Export through a locally installed Pandoc (`platform().pandocConvert`). */
import { platform } from "../platform";
import type { ExportContext } from "./types";

/** `[major, minor]` from a Pandoc version string such as "3.7.0.2" or "pandoc 3.1.11". */
export function parsePandocVersion(version: string | null): [number, number] | null {
  const match = /(\d+)\.(\d+)/.exec(version ?? "");
  return match ? [Number(match[1]), Number(match[2])] : null;
}

function atLeast(version: [number, number] | null, major: number, minor: number): boolean {
  if (!version) return true; // unknown: do not restrict
  return version[0] > major || (version[0] === major && version[1] >= minor);
}

/**
 * Pandoc reader matching what the app renders: GitHub Flavored Markdown plus
 * footnotes, `$` math, YAML metadata and task lists. Extensions that older
 * Pandoc releases do not know are only added when the version supports them.
 */
export function pandocReader(version: string | null): string {
  const v = parsePandocVersion(version);
  const extensions = ["footnotes", "tex_math_dollars", "yaml_metadata_block", "task_lists"];
  if (atLeast(v, 3, 4)) extensions.push("alerts");
  return `gfm${extensions.map((e) => `+${e}`).join("")}`;
}

/** Minimum Pandoc version providing a writer, for the writers that are recent. */
export const WRITER_MIN_VERSION: Record<string, [number, number]> = {
  typst: [3, 1],
  ipynb: [2, 5],
};

export function writerSupported(writer: string, version: string | null): boolean {
  const min = WRITER_MIN_VERSION[writer];
  return !min || atLeast(parsePandocVersion(version), min[0], min[1]);
}

/**
 * Remove the app's `[TOC]` / `[[toc]]` marker lines (Pandoc would print them
 * literally) outside fenced code. `hadToc` tells the caller to ask Pandoc for
 * a table of contents instead.
 */
export function stripTocMarkers(markdown: string): { markdown: string; hadToc: boolean } {
  let fence: string | null = null;
  let hadToc = false;
  const lines = markdown.split("\n").filter((line) => {
    const open = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (open) {
      if (!fence) fence = open[1];
      else if (open[1][0] === fence[0] && open[1].length >= fence.length && /^ {0,3}[`~]+\s*$/.test(line)) fence = null;
      return true;
    }
    if (fence || !/^\s*\[\[?toc\]\]?\s*$/i.test(line)) return true;
    hadToc = true;
    return false;
  });
  return { markdown: lines.join("\n"), hadToc };
}

export async function exportPandoc(context: ExportContext, writer: string, outputPath: string): Promise<void> {
  const version = await platform().pandocVersion();
  if (version === null) throw new Error("Pandoc is not installed. Install Pandoc to export to this format.");
  const { markdown, hadToc } = stripTocMarkers(context.markdown);
  await platform().pandocConvert({
    input: markdown,
    from: pandocReader(version),
    to: writer,
    output: outputPath,
    resourcePath: context.baseDir,
    standalone: true,
    extraArgs: hadToc ? ["--toc"] : [],
  });
}
