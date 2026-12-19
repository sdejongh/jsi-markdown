# Footnotes and callouts

This page combines footnotes with every callout type. Each callout contains several paragraphs, a list and a code block.

## Footnotes

The renderer must number footnotes in order of first reference.[^first] A footnote can be referenced twice, and both references point to the same note.[^shared] The second reference to the shared note appears here.[^shared]

A third footnote contains several paragraphs.[^multi]

Another footnote uses an identifier that is a word rather than a number.[^named-note]

[^first]: This is the first footnote, with a single line of text.
[^shared]: This footnote is referenced twice in the document.
[^named-note]: Footnote identifiers can be words, not only numbers.
[^multi]: The first paragraph of a multi-paragraph footnote.

    The second paragraph, indented by four spaces, still belongs to the same footnote.

    The third paragraph can include a code span such as `footnote-ref`.

## Callouts

> [!NOTE]
> A note explains context that the reader should keep in mind.
>
> It can span several paragraphs, which helps when the explanation needs detail.
>
> - It can contain a list
> - with several items
>
> ```bash
> jsi-markdown --version
> ```

> [!TIP]
> A tip offers a shortcut or a better way of working.
>
> Use the command palette to reach any command without memorising its shortcut.
>
> 1. Open the palette
> 2. Type a few letters of the command name
> 3. Press Enter
>
> ```json
> { "palette": "open", "query": "export" }
> ```

> [!IMPORTANT]
> Important information must be read before continuing.
>
> Save your work before changing the rendering style, because the change refreshes the whole view.
>
> - Back up the folder first
> - Check the export settings
>
> ```text
> Backup location: ~/Documents/backups
> ```

> [!WARNING]
> A warning signals a risk that can cause a problem.
>
> Closing a tab with unsaved changes discards them.
>
> - Watch for the dirty marker in the tab bar
> - Confirm before closing
>
> ```python
> if document.dirty:
>     prompt_save(document)
> ```

> [!CAUTION]
> A caution warns about actions that can cause data loss or security issues.
>
> Enabling the MCP server gives an AI agent control over the editor.
>
> - Enable it only when you need it
> - Disable it when you finish
>
> ```rust
> let enabled = config.mcp.enabled; // false by default
> ```

## Summary

Footnotes stay below the content, and callouts keep their order and styling even when the document is exported.
