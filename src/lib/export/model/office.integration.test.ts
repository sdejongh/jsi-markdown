/**
 * Real-application check support (opt-in): writes DOCX and ODT files for the
 * rich sample document into `$JSI_OFFICE_OUT`, using the real exporters with
 * ImageMagick standing in for the webview canvas rasteriser and the real
 * Mermaid renderer. The files are then checked with headless LibreOffice,
 * pandoc and xmllint by `src/lib/export/model/office-check.sh`.
 *
 *   JSI_OFFICE_OUT=/tmp/out bunx vitest run src/lib/export/model/office.integration.test.ts
 *
 * `JSI_OFFICE_MD=file.md` exports that file instead of the built-in sample.
 * Skipped by `bun run test`.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "vitest";
import { exportDocxWith } from "../docx/index";
import { exportOdtWith } from "../odt/index";
import { mermaidRenderer } from "./canvas";
import type { Rasterizer } from "./resources";
import { SAMPLE_MARKDOWN, sampleContext } from "./sample";

const OUT = process.env.JSI_OFFICE_OUT;

const magickRasterizer: Rasterizer = {
  async rasterize(input, width, height) {
    const dir = mkdtempSync(join(tmpdir(), "jsi-raster-"));
    try {
      const source = join(dir, "svg" in input ? "in.svg" : "in.img");
      writeFileSync(source, "svg" in input ? input.svg : input.bytes);
      const target = join(dir, "out.png");
      execFileSync("magick", ["-background", "white", "-density", "192", source, "-resize", `${Math.round(width * 2)}x${Math.round(height * 2)}!`, target]);
      return new Uint8Array(readFileSync(target));
    } catch {
      return null;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
};

describe.skipIf(!OUT)("office files for the real-application check", () => {
  it("writes sample.docx and sample.odt", async () => {
    mkdirSync(OUT!, { recursive: true });
    const deps = { rasterizer: magickRasterizer, renderDiagram: mermaidRenderer };
    const extra = process.env.JSI_OFFICE_MD ? readFileSync(process.env.JSI_OFFICE_MD, "utf8") : null;
    const context = sampleContext(extra ?? SAMPLE_MARKDOWN);
    writeFileSync(join(OUT!, "sample.docx"), await exportDocxWith(context, deps));
    writeFileSync(join(OUT!, "sample.odt"), await exportOdtWith(context, deps));
    const letter = sampleContext(extra ?? SAMPLE_MARKDOWN, { options: { pdf: { pageSize: "Letter", landscape: true } } });
    writeFileSync(join(OUT!, "sample-letter.docx"), await exportDocxWith(letter, deps));
    writeFileSync(join(OUT!, "sample-letter.odt"), await exportOdtWith(letter, deps));
  }, 60_000);
});
