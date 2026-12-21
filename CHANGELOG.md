# Changelog

All notable changes to JSI Markdown are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.3.1] - 2026-12-21

### Fixed

- In reading mode, clicking a heading in the outline panel scrolls the document to that heading ([#1](https://github.com/sdejongh/jsi-markdown/issues/1)). Opening a search result and the MCP `go_to_line` tool scroll the reading view too.
- Switching back to a tab restores the preview where it was left when the document contains Mermaid diagrams; the position could be off by the height of the diagrams above it.

## [1.3.0] - 2026-12-21

### Added

- Six render themes for the preview and exports: Report (numbered sections), Typewriter, Gruvbox, Catppuccin, Tokyo Night and High Contrast.
- The outline panel folds headings that have sub-headings, with commands and buttons to collapse or expand everything at once.

## [1.2.0] - 2026-12-20

### Added

- Crash recovery: unsaved documents, including ones never saved to a file, are reopened with their changes after an unexpected exit. It can be turned off in Settings > General.
- Pasting an image from the clipboard (a screenshot, an image copied from a browser) saves it in the document's image folder and inserts it.

## [1.1.1] - 2026-12-19

### Added

- Unsaved changes can be shown as a diff before deciding whether to save or discard them.

### Changed

- Closing a folder now also closes the documents opened from it, asking about unsaved ones one by one.
- The Fedora (dnf) repository now checks for new releases every hour.

## [1.1.0] - 2026-12-19

### Added

- Signed apt and dnf package repositories for Linux (x86_64), so the app is updated with the rest of the system.
- Drag images from the file manager into the document, in source or live mode. They are linked where they are or copied into an `assets` folder next to the document.
- Close Folder is available in the main menu and in the explorer header.
- A context menu on images and links in the editor, including from the live preview of a revealed image. It can copy the image next to the document (remote images are downloaded) or remove it, and is usable with the keyboard.
- The About panel shows the Tauri and web engine versions, the license, a link to the source repository and the copyright notice.
- The project is now released under the MIT license.

### Fixed

- Dropping an image onto the window no longer opens it as text.
- Every installer and bundle, including those in sub-folders, is now attached to the release.

## [1.0.0] - 2026-12-19

First release.

### Added

- Four view modes on one editor: source with syntax highlighting, side by side with scroll sync, live (Markdown rendered in place while you type) and reading.
- Folder workspace with tabs, a heading outline and search in files.
- CommonMark and GitHub Flavored Markdown, plus KaTeX math, Mermaid diagrams, footnotes, front matter, callouts (GitHub alert syntax), `[TOC]` and emoji shortcodes.
- Nine render themes for the preview and exports (GitHub, Clean, Academic, Book, Newsprint, Solarized, Nord, Dracula, Terminal), with custom CSS on top of the selected theme.
- Export to self-contained HTML, PDF, DOCX, ODT and EPUB, and, when Pandoc is installed, to LaTeX, Typst, reStructuredText, AsciiDoc, MediaWiki, Org, Textile, RTF, plain text and Jupyter notebook.
- Keymap presets for VS Code, Sublime Text, JetBrains, Emacs and Vim, with per-command custom shortcuts, including AZERTY keyboards.
- Interface in English and French, light and dark, following the GNOME dark/light style on Linux.
- Zen mode with a visible exit button, and zoom commands that scale the document text.
- A welcome guide opened on first launch and from the app menu.
- An embedded MCP server (disabled by default) that lets an AI agent drive the running app, with a stdio mode for clients that do not speak HTTP.
- Portable mode, which keeps settings next to the executable.

[Unreleased]: https://github.com/sdejongh/jsi-markdown/compare/v1.3.1...HEAD
[1.3.1]: https://github.com/sdejongh/jsi-markdown/compare/v1.3.0...v1.3.1
[1.3.0]: https://github.com/sdejongh/jsi-markdown/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/sdejongh/jsi-markdown/compare/v1.1.1...v1.2.0
[1.1.1]: https://github.com/sdejongh/jsi-markdown/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/sdejongh/jsi-markdown/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/sdejongh/jsi-markdown/releases/tag/v1.0.0
