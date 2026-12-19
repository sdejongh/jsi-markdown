# Welcome to JSI Markdown

JSI Markdown is a fast, lightweight editor for Markdown. This short tour shows what you can do. You can close it at any time and reopen it from the **⋯** menu in the top right corner.

## Four ways to view a document

| View | What you see | Best for |
|------|--------------|----------|
| Source | The raw Markdown with syntax highlighting | Writing code-heavy text |
| Split | Source and rendered view side by side | Learning the syntax |
| Live | Rendered view that updates as you type | Everyday writing |
| Reading | The finished document, without editing tools | Proofreading and review |

Switch views with the selector at the top of the window or from the command palette.

## Get things done

- [x] Open this welcome document
- [x] Read the quick tour
- [ ] Open a folder of your own notes
- [ ] Export a document to your preferred format

Use the **command palette** to find any action by name. Open it from the **⋯** menu, type a few letters and press Enter.

> [!TIP]
> You do not need to memorise shortcuts. The command palette lists the shortcut of each command next to its name.

## Work with folders and tabs

Choose **Open folder** in the **⋯** menu to browse a whole project. Each file opens in its own tab, and the folder tree stays on the left so you can move between documents quickly.

## Choose a rendering style

The rendered view follows web standards. In Settings, under **Preview and style**, you can pick a rendering style for headings, code, tables and quotations, and see the result immediately.

## Export your work

Use the **Export** button at the top of the window to produce:

- **HTML**, a single self-contained page
- **PDF**, ready for printing or sharing
- **DOCX**, for Microsoft Word
- **ODT**, for LibreOffice and OpenDocument readers
- **EPUB**, for e-readers

Math, diagrams and callouts are included in every export.

## Keyboard shortcuts

Pick a shortcut preset in Settings under **Keyboard shortcuts**: **VS Code** is the default, and **Sublime Text**, **JetBrains**, **Emacs** and **Vim** are also available. You can change any shortcut individually in the same panel.

## A formula and a diagram

Formulas are written in LaTeX between dollar signs, for example $E = mc^2$, or as a block:

$$
\hat{\sigma} = \frac{1}{n}\sum_{i=1}^{n} x_i
$$

Diagrams are written as Mermaid code blocks:

```mermaid
flowchart LR
    W[Write] --> P[Preview]
    P --> E[Export]
```

Here is a small code block with syntax highlighting:

```python
def greet(name: str) -> str:
    return f"Hello, {name}!"
```

## Let an AI agent help

JSI Markdown includes an optional MCP server that lets an AI agent open, read and edit documents in the editor. It is **disabled by default**. To turn it on, open Settings, go to **AI agents (MCP)** and enable it. You can turn it off again at any time.

## Next steps

Start writing in this document, or create a new file from the **⋯** menu. Happy writing!
