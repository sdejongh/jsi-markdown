# JSI Markdown

JSI Markdown is a desktop Markdown editor for Linux, Windows and macOS. It is built to start fast and stay light: the app is a Tauri shell around the system webview and ships as a single executable, with no runtime to install and no application assets fetched from the network. One editor handles four view modes, a folder workspace, themed rendering and export to several document formats.

## Features

**Editing and views**

- Four view modes on one CodeMirror 6 editor: source (with syntax highlighting), side by side with scroll sync, live (Markdown rendered in place while you type), and reading (rendered output only).
- Folder workspace with tabs, a heading outline and search in files.
- Drag images from the file manager into the document, in source or live mode: they are linked where they are or copied into an `assets` folder next to the document.
- Paste an image from the clipboard (a screenshot, an image copied from a browser): it is saved in the `assets` folder next to the document and inserted.
- Right-click an image or a link in the document to copy the image next to the document (remote images are downloaded) or to remove it.
- Closing a folder closes the documents opened from it. Unsaved documents are asked about one by one, and the changes can be shown as a diff before deciding.
- Crash recovery: unsaved documents, including ones never saved to a file, are reopened with their changes after an unexpected exit.
- Keymap presets: VS Code (default), Sublime Text, JetBrains, Emacs and Vim (modal), with per-command custom shortcuts.
- Interface in English and French, light and dark.

**Markdown**

- CommonMark and GitHub Flavored Markdown.
- KaTeX math, Mermaid diagrams, footnotes, front matter, callouts (GitHub alert syntax), `[TOC]` and emoji shortcodes.

**Render themes**

- Fifteen themes for the preview and exports: GitHub, Clean, Report, Academic, Book, Newsprint, Typewriter, Solarized, Gruvbox, Catppuccin, Tokyo Night, Nord, Dracula, Terminal and High Contrast.
- Custom CSS on top of the selected theme.

**Export**

- Native: HTML (self-contained), PDF, DOCX, ODT and EPUB.
- With [Pandoc](https://pandoc.org) installed, more formats appear: LaTeX, Typst, reStructuredText, AsciiDoc, MediaWiki, Org, Textile, RTF, plain text and Jupyter notebook (`ipynb`). Availability also depends on the Pandoc version.

**AI agents and portability**

- An embedded MCP server (disabled by default) lets an AI agent drive the running app. See [docs/MCP.md](docs/MCP.md).
- Portable mode keeps settings next to the executable.

## Install

Installers and portable builds for Linux, Windows and macOS are attached to each [release](https://github.com/sdejongh/jsi-markdown/releases).

On Linux (x86_64), signed package repositories keep the app up to date with the rest of the system.

Debian, Ubuntu and derivatives:

```bash
curl -fsSL https://sdejongh.github.io/jsi-markdown/jsi-markdown.gpg | sudo tee /usr/share/keyrings/jsi-markdown.gpg >/dev/null
curl -fsSL https://sdejongh.github.io/jsi-markdown/jsi-markdown.sources | sudo tee /etc/apt/sources.list.d/jsi-markdown.sources >/dev/null
sudo apt update
sudo apt install jsi-markdown
```

Fedora, RHEL and derivatives:

```bash
curl -fsSL https://sdejongh.github.io/jsi-markdown/jsi-markdown.repo | sudo tee /etc/yum.repos.d/jsi-markdown.repo >/dev/null
sudo dnf install jsi-markdown
```

## Run from source

Prerequisites, platform notes and release bundles are in [docs/BUILDING.md](docs/BUILDING.md).

```bash
bun install
bun tauri dev      # run the desktop app
bun tauri build    # release bundles
```

## Portable mode

By default settings are stored in the OS configuration directory of the app, in a folder named after the application identifier `com.jsi.markdown` (for example `~/.config/com.jsi.markdown` on Linux).

If a file named `portable` or `jsi-markdown.portable` sits next to the executable, the app stores its settings in a `jsi-markdown-data` folder next to the executable instead. For an AppImage, "next to the executable" means next to the `.AppImage` file; on macOS, next to the `.app` bundle.

## AI agents (MCP)

- The app embeds an MCP server, off by default. Enable it in Settings > AI agents (MCP).
- It uses Streamable HTTP on `127.0.0.1` (default port 7723) and requires a bearer token.
- A `--mcp-stdio` mode lets clients that only speak stdio reach the running app.
- Agents can read and edit open documents, open and save files, search a folder, change view and theme, run commands and export.
- Setup, client configuration and the full tool reference: [docs/MCP.md](docs/MCP.md).

## Security notes

- Rendered Markdown is always sanitised with DOMPurify. Opened documents are untrusted input and cannot run script or reach the host IPC.
- The app makes no network requests for its own assets: fonts, themes and libraries are bundled.
- The only network access comes from documents themselves: remote images they reference over `https` are loaded when the document is rendered or exported.
- The MCP server is off by default, binds to `127.0.0.1` only, and requires a bearer token on every request.

## Project status

Version 1.2.0 is built by CI for Linux, Windows and macOS, but has been run and tested on Linux only. Binaries are unsigned, so your operating system may warn when you start them. Changes between versions are listed in [CHANGELOG.md](CHANGELOG.md).

## Development

```bash
bun install          # install frontend dependencies
bun run check        # svelte-check + TypeScript (must be clean)
bun run test         # vitest unit tests (jsdom)
bun run build        # production frontend build
bun run dev          # Vite dev server on :1420 (browser preview with an in-memory platform)
bun tauri dev        # run the desktop app
bun tauri build      # release bundles
cd src-tauri && cargo check && cargo test && cargo clippy
```

Stack: Tauri 2 (Rust), Svelte 5, TypeScript, Vite, CodeMirror 6, markdown-it, KaTeX, Mermaid, and `rmcp` for MCP. Package manager: bun.

```
src/
  main.ts, App.svelte, app.css   entry, application shell, design tokens
  lib/core/       shared state and contracts (commands, documents, settings, workspace)
  lib/platform/   host abstraction: tauri.ts (real app) and browser.ts (in-memory)
  lib/i18n/       translations (en, fr)
  lib/editor/     CodeMirror editor; editor/live/ is the live preview extension
  lib/keymaps/    key sequence resolver and presets
  lib/markdown/   Markdown to sanitised HTML pipeline
  lib/themes/     render themes     lib/export/   exporters     lib/mcp/   MCP bridge (webview side)
  lib/ui/         application shell components
src-tauri/src/    app setup, settings, filesystem, search, pandoc, pdf/ and mcp/ (Rust backend)
```

Project conventions (commands as the single dispatch point, i18n rules, security rules) are described in [CLAUDE.md](CLAUDE.md).

## License

JSI Markdown is released under the [MIT License](LICENSE).
