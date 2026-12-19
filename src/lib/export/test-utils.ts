/** Shared helpers of the export unit tests (not part of the application bundle). */
import { vi } from "vitest";
import { browserPlatform } from "../platform/browser";
import { setPlatform } from "../platform";
import type { PandocRequest, Platform } from "../platform/types";
import type { PdfOptions } from "../core/types";
import { clearMermaidCache, mermaidBackend } from "../markdown/mermaid";

/** A valid 1x1 red PNG. */
export const PNG_1X1 = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg=="),
  (c) => c.charCodeAt(0),
);
export const PNG_1X1_DATA_URI = `data:image/png;base64,${btoa(String.fromCharCode(...PNG_1X1))}`;

export const SAMPLE_MD = `---
title: Field Notes
author: Ada Lovelace
date: 2026-03-05
lang: en
---

# Field Notes

An introduction with **bold**, *italic*, \`code\` and a [link to the second part](#second-part).
Footnotes work too[^1]. See the [other file](./other.md) and [the site](https://example.com).

![Pixel](pixel.png "A pixel")

![Inline](${PNG_1X1_DATA_URI})

> [!NOTE]
> Callouts are supported.

## Lists

- [x] done
- [ ] todo

1. one
2. two

# Second part

The formula $E = mc^2$ and the display one:

$$
\\sum_{i=1}^{n} \\mathbf{x}_i \\in \\mathbb{R}
$$

| a | b |
|---|---|
| 1 | 2 |

\`\`\`js
const x = 1;
\`\`\`

\`\`\`mermaid
graph TD; A-->B
\`\`\`

Back to [the start](#field-notes).

[^1]: The footnote text.
`;

export const MERMAID_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><rect width="100" height="50" fill="#eee"/><text x="5" y="25">A to B</text></svg>';

/** Make Mermaid deterministic and DOM-free for jsdom. */
export function stubMermaid(): void {
  clearMermaidCache();
  vi.spyOn(mermaidBackend, "render").mockImplementation((async () => MERMAID_SVG) as never);
}

export interface FakePlatform extends Platform {
  files: Map<string, Uint8Array | string>;
  printed: { html: string; path: string; options: PdfOptions }[];
  converted: PandocRequest[];
  savePath: string | null;
}

export function installFakePlatform(
  options: { files?: Record<string, Uint8Array | string>; pandoc?: string | null; savePath?: string | null } = {},
): FakePlatform {
  const files = new Map<string, Uint8Array | string>(Object.entries(options.files ?? {}));
  const fake = {
    ...browserPlatform,
    files,
    printed: [] as FakePlatform["printed"],
    converted: [] as PandocRequest[],
    savePath: options.savePath ?? null,
    async readBinaryFile(path: string) {
      const value = files.get(path);
      if (value === undefined) throw new Error(`File not found: ${path}`);
      return typeof value === "string" ? new TextEncoder().encode(value) : value;
    },
    async writeBinaryFile(path: string, bytes: Uint8Array) {
      files.set(path, bytes);
    },
    async writeTextFile(path: string, content: string) {
      files.set(path, content);
    },
    async appInfo() {
      return { version: "0.0.0-test", platform: "linux" as const, portable: false, initialPaths: [] };
    },
    fileUrl: (path: string) => `file://${path}`,
    pickSavePath: async () => fake.savePath,
    async printToPdf(html: string, path: string, pdf: PdfOptions) {
      fake.printed.push({ html, path, options: pdf });
    },
    pandocVersion: async () => (options.pandoc === undefined ? null : options.pandoc),
    async pandocConvert(request: PandocRequest) {
      fake.converted.push(request);
    },
  } as FakePlatform;
  setPlatform(fake);
  return fake;
}

export function xmlDoc(text: string): Document {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  const error = doc.querySelector("parsererror");
  if (error) throw new Error(`XML parse error: ${error.textContent}`);
  return doc;
}

/**
 * In the unit tests the font URLs are Vite dev paths (`/node_modules/...`): serve them
 * from disk, and delegate everything else to the previous fetch.
 */
export function stubFontFetch(): void {
  const previous = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    if (typeof input === "string" && input.startsWith("/node_modules/")) {
      const { readFileSync } = await import("node:fs");
      return new Response(readFileSync(`${process.cwd()}${input.split("?")[0]}`));
    }
    return previous(input, init);
  });
}
