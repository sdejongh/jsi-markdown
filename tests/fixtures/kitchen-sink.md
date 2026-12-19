---
title: Kitchen sink
author: JSI Markdown test suite
date: 2026-01-10
tags:
  - fixtures
  - regression
lang: en
---

# Kitchen Sink

[TOC]

This document uses every feature that JSI Markdown supports. It is meant for renderer, exporter and editor tests, so every construct appears at least once. Emoji shortcodes work anywhere in text, for example :rocket: :white_check_mark: :warning:.

## Text formatting

Plain paragraphs wrap naturally across lines in the source. A blank line starts a new paragraph, so this sentence belongs to the same paragraph as the one before it.

This sentence has **bold text**, *italic text*, ***bold and italic together***, ~~strikethrough~~ and `inline code`.

You can also write __double underscore bold__ and _single underscore italic_ text.

Links come in three flavours. An inline link to [the CommonMark site](https://commonmark.org "CommonMark specification"). A reference-style link to [the GFM spec][gfm-spec]. An autolink such as https://github.github.com/gfm/ that needs no brackets.

[gfm-spec]: https://github.github.com/gfm/ "GitHub Flavored Markdown Spec"

Images use relative paths for local files: ![Sample screenshot](images/sample.png). Remote images work too: ![Markdown mark](https://upload.wikimedia.org/wikipedia/commons/4/48/Markdown-mark.svg).

Hard line breaks are created with two trailing spaces  
so this line starts on a new line, and with a backslash at the end\
which also breaks the line.

## Headings level two

### Headings level three

#### Headings level four

##### Headings level five

###### Headings level six

## Lists

### Nested mixed lists

1. Plan the release
   - Write the changelog
     - Collect merged pull requests
     - Group them by label
   - Update the version number
2. Build the artifacts
   1. Linux AppImage
   2. Windows installer
      - Signed with the release key
      - Uploaded to the download page
3. Announce the release
   - Post on the forum
   - Send the newsletter

### Unordered list with mixed markers

- First item with a dash
* Second item with an asterisk
+ Third item with a plus sign
  - A sub item under the plus sign
    - A sub-sub item

### Task lists

- [x] Set up the repository
- [x] Choose the Markdown parser
- [ ] Implement live preview
  - [x] Block math
  - [ ] Mermaid diagrams
- [ ] Ship version 1.0

## Block quotes

> A single block quote with a sentence in it.
>
> > A nested block quote inside the first one.
> > It can span several lines.
> >
> > > Even deeper, a third level of quoting.

## Callouts

> [!NOTE]
> Notes highlight information that users should know, even when skimming.

> [!TIP]
> Tips suggest optional shortcuts that save time.
> Press the command palette shortcut to find almost any action.

> [!IMPORTANT]
> Important information is required for success.
> Read it before you export.

> [!WARNING]
> Warnings describe potential problems.
> Unsaved changes are lost if you close the tab without saving.

> [!CAUTION]
> Cautions describe actions that can cause data loss or security problems.
> Do not open untrusted files with the MCP server enabled.

## Tables

### Simple table

| Fruit  | Colour | Count |
|--------|--------|-------|
| Apple  | Red    | 3     |
| Banana | Yellow | 12    |
| Kiwi   | Green  | 7     |

### Aligned table

| Left aligned | Centre aligned | Right aligned |
|:-------------|:--------------:|--------------:|
| alpha        | beta           | 1.00          |
| gamma        | delta          | 22.50         |
| epsilon      | zeta           | 333.75        |

### Wide table with inline formatting

| ID | Feature | Status | Owner | Priority | Effort | Target | Notes |
|----|---------|--------|-------|----------|--------|--------|-------|
| 1 | **Live preview** | `done` | Alice | High | 5d | v0.9 | Uses [CodeMirror](https://codemirror.net) |
| 2 | *Export to PDF* | `in progress` | Bob | High | 8d | v1.0 | Native engine, see ~~old plan~~ |
| 3 | Math (KaTeX) | `done` | Carol | Medium | 2d | v0.9 | Inline and block |
| 4 | Mermaid | `review` | Dan | Medium | 3d | v1.0 | Lazy loaded |
| 5 | Callouts | `done` | Eve | Low | 1d | v0.9 | Five types |
| 6 | Front matter | `done` | Frank | Low | 1d | v0.9 | YAML only |
| 7 | MCP server | `planned` | Grace | High | 10d | v1.1 | **Opt-in** only |
| 8 | Shortcut presets | `done` | Heidi | High | 4d | v1.0 | VS Code, Vim, Emacs |

## Code blocks

Code blocks use fenced syntax with a language tag for syntax highlighting.

```typescript
interface Document {
  path: string;
  content: string;
  dirty: boolean;
}

export function markDirty(doc: Document): Document {
  return { ...doc, dirty: true };
}
```

```python
from dataclasses import dataclass


@dataclass
class Heading:
    level: int
    text: str

    def anchor(self) -> str:
        return self.text.lower().replace(" ", "-")


print(Heading(2, "Getting Started").anchor())
```

```rust
fn word_count(text: &str) -> usize {
    text.split_whitespace().count()
}

fn main() {
    let sample = "Markdown is a lightweight markup language";
    println!("words: {}", word_count(sample));
}
```

```bash
#!/usr/bin/env bash
set -euo pipefail

for file in docs/*.md; do
  echo "exporting ${file}"
  jsi-markdown export --format html "${file}"
done
```

```json
{
  "name": "jsi-markdown",
  "version": "0.1.0",
  "features": ["math", "mermaid", "callouts"],
  "export": { "html": true, "pdf": true }
}
```

```html
<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><title>Sample</title></head>
  <body><p class="intro">Hello, <em>world</em>.</p></body>
</html>
```

A code block without a language tag:

```
plain text block
    indentation is kept
no highlighting is applied
```

## Math

Inline math appears in a sentence, such as $e^{i\pi} + 1 = 0$, or the quadratic formula $x = \frac{-b \pm \sqrt{b^2-4ac}}{2a}$ used everywhere.

Block math stands on its own:

$$
\int_{0}^{\infty} e^{-x^{2}}\,dx = \frac{\sqrt{\pi}}{2}
$$

A sum in block form:

$$
\sum_{k=1}^{n} k = \frac{n(n+1)}{2}
$$

## Diagrams

A flowchart rendered with Mermaid:

```mermaid
flowchart LR
    A[Open file] --> B{Has front matter?}
    B -- Yes --> C[Parse YAML]
    B -- No --> D[Skip metadata]
    C --> E[Render body]
    D --> E
```

A sequence diagram rendered with Mermaid:

```mermaid
sequenceDiagram
    participant U as User
    participant E as Editor
    participant X as Exporter
    U->>E: Edit markdown
    E-->>U: Live preview updated
    U->>X: Export to PDF
    X-->>U: File written
```

## Footnotes

Footnotes are useful for citations.[^cm] They can also hold longer notes.[^long]

[^cm]: The CommonMark specification defines the core syntax.
[^long]: The first paragraph of a long footnote.

    The second paragraph is indented by four spaces so that it belongs to the footnote.

## Emoji and special characters

Shortcodes: :smile: :tada: :bulb: :memo: :books:.

Symbols such as © 2026, en dash – and an ellipsis … appear as typed.

## Definition list

First Term
: The definition of the first term, which can be a sentence.

Second Term
: The definition of the second term.
: A second definition for the same term.

## Inline HTML

Press <kbd>Ctrl</kbd> + <kbd>S</kbd> to save the document.

Water is H<sub>2</sub>O and the area of a circle is πr<sup>2</sup>.

<details>
<summary>Click to expand the hidden section</summary>

This content is hidden until the reader opens the section.

- It can contain lists
- and **formatting**

</details>

## Horizontal rules

Content above the first rule.

---

Content between two rules.

***

Content below the second rule.

## Long-form notes

The following section summarises the release process in a few sentences. It starts with the preparation phase, where developers freeze the feature set and confirm that all tests pass on every platform. The second phase focuses on documentation, where the team updates the welcome document, the README and the changelog. The final phase covers packaging, signing and publishing the artifacts for each operating system.

### Checklist for the release

- [x] Freeze the feature set
- [x] Run the full test suite
- [ ] Update the changelog
- [ ] Sign the Windows installer
- [ ] Notarise the macOS application
- [ ] Publish the Linux packages

### Reference table of commands

| Command | Description | Example |
|:--------|:------------|:--------|
| `jsi-markdown open` | Opens a file or folder | `jsi-markdown open ./notes` |
| `jsi-markdown export` | Exports a document | `jsi-markdown export --format pdf doc.md` |
| `jsi-markdown serve` | Starts the MCP server | `jsi-markdown serve --port 7331` |

### Closing thoughts

Writing Markdown should feel fast and calm. Keep the source readable, let the rendered view reflect every change, and export to the format your readers expect. When in doubt, check the [documentation](https://example.com/docs) or the welcome document inside the application.
