# GitHub Flavored Markdown

This fixture covers the GFM extensions only: tables, task lists, strikethrough and autolinks.

## Tables

### Basic table

| Name  | Role     |
|-------|----------|
| Ada   | Engineer |
| Linus | Maintainer |

### Alignment

| Left | Centre | Right |
|:-----|:------:|------:|
| a    | b      | c     |
| 1    | 22     | 333   |
| x    | y      | z     |

### Inline content in cells

| Syntax | Result | Notes |
|--------|--------|-------|
| `**bold**` | **bold** | Strong emphasis |
| `*italic*` | *italic* | Emphasis |
| `~~strike~~` | ~~strike~~ | Strikethrough |
| `[link](https://example.com)` | [link](https://example.com) | Inline link |
| `a \| b` | a \| b | Escaped pipe inside a cell |

### Empty cells

| Column A | Column B | Column C |
|----------|----------|----------|
| filled   |          | filled   |
|          | filled   |          |

### Table without outer pipes

Name | Score
--- | ---:
Ada | 98
Grace | 100

## Task lists

- [ ] Write the first draft
- [x] Review the draft
- [ ] Publish the article
  - [x] Check the links
  - [ ] Add screenshots

Ordered task list:

1. [x] Install the dependencies
2. [x] Run the build
3. [ ] Run the tests

Task items with inline formatting:

- [x] **Important:** update the `CHANGELOG.md`
- [ ] Ask for review from @example-reviewer in the ~~old~~ new process

## Strikethrough

This sentence contains ~~an outdated fact~~ a corrected one.

Strikethrough can wrap ~~**bold and struck**~~ text, and ~~single tilde~~ also works.

## Autolinks

Bare URLs are linked automatically: https://github.com/github/docs and http://example.org/path?query=1.

An email address such as contact@example.com is also linked by GFM autolinking.

Angle-bracket autolinks work as well: <https://commonmark.org> and <mailto:hello@example.com>.

URLs inside parentheses like (see https://www.w3.org/TR/markdown/) keep the closing parenthesis outside the link.

## Mixed usage

| Item | Status | Link |
|------|--------|------|
| Tables | done | https://github.github.com/gfm/#tables-extension- |
| Task lists | done | https://github.github.com/gfm/#task-list-items-extension- |
| Strikethrough | ~~pending~~ done | https://github.github.com/gfm/#strikethrough-extension- |
| Autolinks | done | https://github.github.com/gfm/#autolinks-extension- |

- [x] All four extensions are implemented
- [ ] Extension interoperability tests are written
