/** Rich sample document and helpers for the office exporter tests (not used by the app). */
import type { ExportContext, LoadedImage } from "../types";

/** 120x60 gradient PNG. */
export const SAMPLE_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAHgAAAA8CAMAAACac46aAAAAtFBMVEUlY+spY+csZOQwZOAzZN03ZNk7ZdU+ZdJCZc5FZctJZsdNZsNQZsBUZ7xXZ7hbZ7VeZ7FiaK5maKppaKZtaKNwaZ90aZx4aZh7apR/apGCao2GaoqKa4aNa4KRa3+Ua3uYbHecbHSfbHCjbG2mbWmqbWWubWKxbl61blu4ble8blPAb1DDb0zHb0nKb0XOcEHRcD7VcDrZcTbccTPgcS/ncijjcSzrciTuciHych31cxr5cxaytfNuAAAAuUlEQVRYw8XKCU5CURBE0auAMsqszAoyDyrw/gNl//siH7Zgck/SnXRXgeVBwqOEjISshJyEJwnPEvISChKKEkoSyhIqEl4kVCXUJNQlNCQ0JbQktCW8SniT0JHQldCT0JcwkDCUMJLwLuFDwljCRMKnhKmEmYS5hIWEpYSVhLWEjYSthJ2ELwnfEn4k7CUcJBwlBAkhJDFJQogxpDs9Y7xF93+axDS9zb3wH30SCScJZwm/Ev4kXCRXMys9UR7ibwYAAAAASUVORK5CYII=";

export const SAMPLE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><rect x="5" y="5" width="190" height="90" rx="12" fill="#dbeafe" stroke="#1d4ed8" stroke-width="4"/><text x="100" y="60" font-size="28" text-anchor="middle" fill="#1e3a8a">SVG image</text></svg>';

export const SAMPLE_MARKDOWN = `---
title: Quarterly Report <Draft> & "Notes"
author: Ada Lovelace
date: 2026-12-19
lang: en
---

[TOC]

# Introduction

This paragraph has **bold**, *italic*, ~~struck~~, \`inline code\`, <mark>highlight</mark>, H<sub>2</sub>O, x<sup>2</sup>,
<kbd>Ctrl</kbd>+<kbd>S</kbd> and a [link to example](https://example.com/a%20b?q=1&r=2&x=<y>), plus an internal
link to the [code section](#code-blocks).\\
This line follows a hard break. Emoji: :rocket: and a footnote[^first].

## Lists

- First bullet
- Second bullet with **bold**
  - Nested bullet
    - Third level
      - Fourth level
- Back to the first level

1. One
2. Two
   1. Two point one
   2. Two point two
3. Three

A paragraph between the lists.

5. Five (starts at five)
6. Six

- [x] Done task
- [ ] Open task
  - [ ] Nested open task

Term one
: Definition of term one.

Term two
: Definition of term two.

## Quotes and callouts

> A quote with *emphasis*.
>
> > A nested quote.

> [!NOTE]
> Notes carry **useful** information.

> [!WARNING]
> Careful with this one.

## Code blocks

\`\`\`ts
// A comment
export function greet(name: string): string {
    return \`Hello, \${name}!\`; // indentation kept
}
\`\`\`

## Tables

| Left | Center | Right |
|:-----|:------:|------:|
| a **bold** cell | \`code\` | 1.00 |
| longer text in the cell that wraps | b | 22.50 |

## Math

Inline math $E = mc^2$ and $\\frac{a+b}{2}$ in text.

$$
\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}
$$

$$
\\int_0^1 x^2\\,dx = \\frac{1}{3} \\qquad \\sqrt[3]{x} \\qquad \\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix} \\qquad \\hat{y} \\qquad \\overline{AB}
$$

## Images and diagrams

![A small PNG](sample.png)

![An SVG image](sample.svg)

![Missing image](missing.png)

\`\`\`mermaid
graph TD
  A[Start] --> B{Choice}
  B -->|yes| C[Done]
\`\`\`

---

Final paragraph with a second footnote[^second] and illegal \u0001 control \u000b characters.

[^first]: The first footnote, with *emphasis*.
[^second]: The second footnote.
`;

export function sampleLoadImage(src: string): Promise<LoadedImage | null> {
  if (src === "sample.png") {
    const bytes = Uint8Array.from(atob(SAMPLE_PNG_BASE64), (c) => c.charCodeAt(0));
    return Promise.resolve({ bytes, mime: "image/png", width: 0, height: 0 });
  }
  if (src === "sample.svg") {
    return Promise.resolve({ bytes: new TextEncoder().encode(SAMPLE_SVG), mime: "image/svg+xml", width: 0, height: 0 });
  }
  return Promise.resolve(null);
}

export function sampleContext(markdown = SAMPLE_MARKDOWN, overrides: Partial<ExportContext> = {}): ExportContext {
  return {
    markdown,
    title: "Quarterly Report <Draft> & \"Notes\"",
    author: "Ada Lovelace",
    date: "2026-12-19",
    lang: "en",
    frontMatter: { title: "Quarterly Report <Draft> & \"Notes\"", author: "Ada Lovelace", date: "2026-12-19", lang: "en" },
    baseDir: null,
    themeId: "github",
    scheme: "light",
    options: {},
    loadImage: sampleLoadImage,
    ...overrides,
  };
}
