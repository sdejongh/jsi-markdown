# Edge cases

This document collects tricky but valid Markdown. Every construct here must parse without error.

## Deeply nested lists

- Level one
  - Level two
    - Level three
      - Level four
        - Level five
          - Level six
            - Level seven with `code`
              - Level eight with **bold**
- Back at level one

1. First
   1. Nested ordered
      1. Nested again
         1. And once more
            1. Deepest ordered item

## A list interrupted by code blocks

1. Install the dependencies:

   ```bash
   bun install
   ```

2. Start the development server:

   ```bash
   bun run dev
   ```

3. Open the browser at the address printed in the terminal.

## Very long lines

This paragraph is one long line without any line break so that the renderer has to wrap it. It keeps going with more and more words to pass the six hundred character mark: the quick brown fox jumps over the lazy dog while the editor keeps every sentence intact, the preview stays responsive, the cursor remains where the writer left it, and the scroll position follows the caret without jumping. Wrapping should happen at word boundaries, nothing should overflow the viewport, and the paragraph should remain selectable from the first character to the last character of the sentence without any hidden text.

A long URL that should not break the layout:
https://example.com/a/very/long/path/that/goes/on/and/on/with/many/segments/segment-after-segment-after-segment-after-segment-after-segment-after-segment-after-segment-after-segment-after-segment-after-segment-after-segment-after-segment-after-segment-after-segment-after-segment-after-segment-after-segment-after-segment-after-segment-after-segment-after-segment-after-segment-after-segment-after-segment-after-segment-after-segment-after-segment-after-segment-after-segment-after-segment-end.html

## Headings with inline formatting

### A heading with **bold** and *italic* words

### A heading with `inline code` and a [link](https://example.com)

### A heading with ~~strikethrough~~ text

## Duplicate headings

### Setup

Instructions for the first setup.

### Setup

Instructions for the second setup. The anchor generator must give this heading a unique slug.

## Headings with punctuation and non-ASCII characters

### What's new? (Version 2.0 — "beta")

### Résumé & données : état des lieux

### 日本語の見出し

### Überblick über die Änderungen

## Setext headings

Setext level one
================

Setext level two
----------------

## Unicode

Texte en français : l'éléphant était très élégant à Noël, près du café où l'on sert des crêpes à la crème.

Chinese: 快速的棕色狐狸跳过了懒惰的狗。 Japanese: 素早い茶色の狐が怠け者の犬を飛び越える。

Arabic (right-to-left): الثعلب البني السريع يقفز فوق الكلب الكسول.

Hebrew: השועל החום המהיר קופץ מעל הכלב העצלן.

Emoji, including multi-codepoint sequences: 😀 🚀 👍🏽 👨‍👩‍👧‍👦 🏳️‍🌈 🇫🇷 ❤️ 👩🏽‍💻.

Combining accents typed as separate code points: e\u0301 (e followed by a combining acute accent).

## Escaped characters

\*not italic\* and \*\*not bold\*\*.

Backslash escapes for punctuation: \# not a heading, \[not a link\], \`not code\`, and \\ a single backslash.

Escaped pipes and underscores: snake\_case\_name and 1 \* 2 \* 3.

## Empty table cell

| Key | Value |
|-----|-------|
| name | |
| empty | |
| filled | yes |

## Code block containing triple backticks

The fence below uses four backticks so that the inner triple backticks stay as text:

````markdown
```js
console.log("this fence lives inside a four backtick block")
```
````

## Tabs and spaces indentation

A list indented with spaces:

- item with spaces
  - nested with two spaces
    - nested with four spaces

The same structure with tabs (the file contains real tab characters):

- item with a tab
	- nested with one tab
		- nested with two tabs

Code indented with a tab:

	function tabbed() {
		return "indented with a tab";
	}

## Trailing whitespace line breaks

First line of a poem with a hard break  
second line of the poem with a hard break  
third line closes the stanza.

## Windows-looking paths

The configuration lives at C:\Users\jane\AppData\Roaming\JSI Markdown\config.toml on Windows.

A UNC path also appears: \\fileserver\share\notes\meeting.md

Inside code the path is literal: `C:\Program Files\JSI Markdown\jsi-markdown.exe`

Mixed separators: C:/Users/jane/Documents\notes/today.md

## Miscellaneous

A line with only punctuation that is not a list: - (dash in parentheses).

Hard to parse but valid: *emphasis with **nested strong** inside* and `code with * asterisk`.

Numbers that look like list markers in the middle of a sentence: the year 2026. is not a list.

Entities: &copy; &amp; &lt;tag&gt; &#x1F600; (should render as ©, &, <tag> and an emoji).
