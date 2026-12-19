/** One rich Markdown document exercising the whole DOM vocabulary of the renderer. */
const longCode = Array.from({ length: 40 }, (_, i) => `  const value${i} = compute(${i}, "item-${i}"); // line ${i + 1}: a deliberately long trailing comment to test wrapping and scrolling`).join("\n");

export const sample = `---
title: Theme harness
---

# Theme harness: the quick brown fox

[TOC]

A paragraph with **strong**, *emphasis*, ***both***, ~~strikethrough~~, \`inline code\`, <mark>marked</mark> text, a [regular link](https://example.com), a [visited-style link](#lists), and an autolink https://example.com/very/long/path. Press <kbd>Ctrl</kbd> + <kbd>K</kbd>. H<sub>2</sub>O and E = mc<sup>2</sup>. The <abbr title="HyperText Markup Language">HTML</abbr> spec. Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat. Extraordinarily hyphenation-sensitive internationalization words appear here.

A second paragraph follows the first so paragraph spacing, indentation and justification are visible. Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur. Excepteur sint occaecat cupidatat non proident.

## Headings

### Third level heading

#### Fourth level heading

##### Fifth level heading

###### Sixth level heading

## Lists

- Unordered item one
- Unordered item two
  - Nested level two
    - Nested level three
      - Nested level four
- Unordered item three

1. Ordered one
2. Ordered two
   1. Nested ordered
      1. Deeply nested ordered
3. Ordered three

- [x] Done task
- [ ] Open task
  - [x] Nested done task
  - [ ] Nested open task
- [ ] Another open task with a long description that wraps onto a second line to check the alignment of the checkbox

Loose list:

- First loose item

  Second paragraph in the item.

- Second loose item

Term One
:   Definition of the first term.

Term Two
:   Definition of the second term, long enough to wrap over more than one line so the hanging indentation is visible.

## Quotes and callouts

> A block quote with **formatting**.
>
> > A nested quote inside it.

> [!NOTE]
> Useful information that users should know.

> [!TIP]
> Helpful advice for doing things better.

> [!IMPORTANT]
> Key information users need to know.

> [!WARNING]
> Urgent info that needs immediate attention.

> [!CAUTION]
> Advises about risks or negative outcomes, with \`code\` and a [link](#).

## Tables

| Left | Center | Right |
|:-----|:------:|------:|
| a    | b      | 1     |
| c    | d      | 22    |
| e    | f      | 333   |

| Name | Description | Version | License | Platform | Size | Maintainer | Homepage | Last release | Downloads per week | Open issues | Notes |
|------|-------------|--------:|---------|----------|-----:|------------|----------|--------------|-------------------:|------------:|-------|
| alpha | The first and most important package of the whole collection | 1.2.3 | MIT | Linux, macOS, Windows | 120 kB | someone@example.com | https://example.com/alpha | 2026-01-15 | 1,204,331 | 12 | Stable |
| beta | A second package with another very long description | 0.9.0 | Apache-2.0 | Linux | 80 kB | other@example.com | https://example.com/beta | 2025-11-02 | 54,200 | 3 | Experimental |

## Code

Inline \`const x = 1\` and a block:

\`\`\`ts
// A TypeScript sample
import { readFile } from "node:fs/promises";

interface User { id: number; name: string; tags?: string[] }

export async function load<T extends User>(path: string): Promise<T[]> {
  const raw = await readFile(path, "utf8");
  const re = /"id":\\s*(\\d+)/g;
  if (!raw || raw.length > 1_000_000) throw new Error(\`too big: \${raw.length}\`);
  return JSON.parse(raw) as T[];
}

@decorator class Foo extends Bar { private static readonly LIMIT = 0xff; }
\`\`\`

\`\`\`python
@cache
def fib(n: int) -> int:
    """Return the n-th Fibonacci number."""
    return n if n < 2 else fib(n - 1) + fib(n - 2)

print(f"{fib(30)=}", None, True, 3.14)
\`\`\`

\`\`\`html
<!doctype html>
<div class="card" id="main" data-x="1"><a href="https://example.com">Link</a> &amp; text</div>
<style>.card > p:hover { color: #f00; margin: 0 auto }</style>
\`\`\`

\`\`\`css
@media (min-width: 40em) { .card > p:hover, #main[data-x="1"]::before { color: #f00; margin: 0 auto !important } }
\`\`\`

\`\`\`bash
#!/usr/bin/env bash
set -euo pipefail
for f in *.md; do echo "Processing $f" | tee -a log.txt; done
\`\`\`

\`\`\`json
{ "name": "demo", "version": "1.0.0", "private": true, "nested": { "list": [1, 2.5, null, true] } }
\`\`\`

\`\`\`sql
SELECT u.id, COUNT(*) AS n FROM users u JOIN posts p ON p.user_id = u.id WHERE u.active = 1 GROUP BY u.id;
\`\`\`

\`\`\`rust
fn main() { let v: Vec<u32> = (1..=5).map(|x| x * x).collect(); println!("{v:?}"); }
\`\`\`

\`\`\`diff
--- a/file.txt
+++ b/file.txt
@@ -1,3 +1,3 @@
 unchanged
-removed line
+added line
\`\`\`

A very long code block (scrolls on screen, wraps in print):

\`\`\`js
function main() {
${longCode}
}
\`\`\`

## Images and rules

![A wide placeholder image](data:image/svg+xml;utf8,%3Csvg%20xmlns%3D%27http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%27%20width%3D%271200%27%20height%3D%27240%27%3E%3Crect%20width%3D%271200%27%20height%3D%27240%27%20fill%3D%27%236c8ebf%27%2F%3E%3Ctext%20x%3D%27600%27%20y%3D%27135%27%20font-size%3D%2748%27%20text-anchor%3D%27middle%27%20fill%3D%27white%27%3E1200x240%20image%3C%2Ftext%3E%3C%2Fsvg%3E)

---

## Math

Inline math $E = mc^2$ and $\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}$ in a sentence.

$$
\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}
$$

An invalid formula: $\\frac{1}{$ and a block:

$$
\\begin{bmatrix} a & b \\\\ \\undefinedcommand \\end{bmatrix}
$$

## Diagram

\`\`\`mermaid
graph LR
  A[Write Markdown] --> B{Render}
  B -->|preview| C[Pane]
  B -->|export| D[PDF / HTML / EPUB]
\`\`\`

An invalid diagram:

\`\`\`mermaid
graph LR
  A --> -->
\`\`\`

## Footnotes

A sentence with a footnote[^1] and another one[^note].

[^1]: The first footnote text.
[^note]: A second, longer footnote with **formatting** and a [link](https://example.com).

<details><summary>Collapsible section</summary>

Hidden content with \`code\`.

</details>

Final paragraph. :tada: :rocket: emoji.
`;
