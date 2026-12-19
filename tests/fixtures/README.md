# Markdown fixtures

Sample documents used by renderer, exporter, sanitiser and performance tests.

| File | Purpose |
|------|---------|
| `kitchen-sink.md` | One document that uses every supported feature (CommonMark, GFM, math, Mermaid, callouts, footnotes, front matter, inline HTML). Main regression sample. |
| `gfm.md` | GitHub Flavored Markdown only: tables, task lists, strikethrough, autolinks. |
| `math.md` | KaTeX formulas (inline and block), dollar amounts that must stay plain text, and one invalid formula. |
| `mermaid.md` | Six valid Mermaid diagram types (flowchart, sequence, class, state, gantt, pie) and one invalid diagram. |
| `front-matter.md` | YAML front matter (title, author, date, tags, lang) with a body that has no level-one heading. |
| `footnotes-callouts.md` | Footnotes (including a multi-paragraph one and one referenced twice) and all five callout types with rich content. |
| `edge-cases.md` | Deep nesting, long lines, duplicate headings, Unicode and right-to-left text, escapes, empty cells, Windows paths. |
| `unsafe.md` | Hostile HTML and URLs (script, event handlers, iframes, data URLs, SVG, forms, base tag) for sanitiser tests. |
| `generate-long.mjs` | Script that prints a deterministic document of N lines (default 10000) for large-document and performance tests. |

## Generating the long document

```bash
node tests/fixtures/generate-long.mjs 2000 > /tmp/long-2000.md
node tests/fixtures/generate-long.mjs 2000 | wc -l
```
