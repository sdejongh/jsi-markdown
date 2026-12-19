/** The list of export formats available on this machine. */
import { t } from "../i18n/index.svelte";
import { platform } from "../platform";
import type { ExportFormatInfo } from "./index";
import { writerSupported } from "./pandoc";

const NATIVE: { id: ExportFormatInfo["id"]; extension: string }[] = [
  { id: "html", extension: "html" },
  { id: "pdf", extension: "pdf" },
  { id: "docx", extension: "docx" },
  { id: "odt", extension: "odt" },
  { id: "epub", extension: "epub" },
];

/** Pandoc writers offered when Pandoc is installed. */
const PANDOC_WRITERS: { writer: string; extension: string }[] = [
  { writer: "latex", extension: "tex" },
  { writer: "typst", extension: "typ" },
  { writer: "rst", extension: "rst" },
  { writer: "asciidoc", extension: "adoc" },
  { writer: "mediawiki", extension: "wiki" },
  { writer: "org", extension: "org" },
  { writer: "textile", extension: "textile" },
  { writer: "rtf", extension: "rtf" },
  { writer: "plain", extension: "txt" },
  { writer: "ipynb", extension: "ipynb" },
];

let probe: Promise<string | null> | null = null;

/** The installed Pandoc version (cached for the session; a failed probe is retried). */
export function pandocVersion(): Promise<string | null> {
  if (!probe) {
    probe = platform()
      .pandocVersion()
      .catch(() => {
        probe = null;
        return null;
      });
  }
  return probe;
}

/** Forget the cached Pandoc probe (tests, or after the user installed Pandoc). */
export function resetFormatCache(): void {
  probe = null;
}

export function pandocWriterOf(format: string): string | null {
  return format.startsWith("pandoc:") ? format.slice("pandoc:".length) : null;
}

export async function listFormats(): Promise<ExportFormatInfo[]> {
  const formats: ExportFormatInfo[] = NATIVE.map((f) => ({
    id: f.id,
    label: t(`export.format.${f.id}`),
    extension: f.extension,
    kind: "native",
  }));
  const version = await pandocVersion();
  if (version !== null) {
    for (const { writer, extension } of PANDOC_WRITERS) {
      if (!writerSupported(writer, version)) continue;
      formats.push({ id: `pandoc:${writer}`, label: t(`export.format.${writer}`), extension, kind: "pandoc" });
    }
  }
  return formats;
}
