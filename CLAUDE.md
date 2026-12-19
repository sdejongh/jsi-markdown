# JSI Markdown

A fast, lightweight, cross-platform (Linux, Windows, macOS) desktop Markdown editor
shipped as a single executable. Priorities, in order: performance and small footprint,
ergonomics and readability, professional 2026-grade design.

## Language rule

Everything in the repository is written in **English**: code, identifiers, comments,
documentation, commit messages. The only French text is the French UI dictionary
(`src/lib/i18n/locales/fr/`).

## Stack

- **Shell**: Tauri 2 (Rust backend in `src-tauri/`, system webview). Rust crates are pinned
  to the stable `2.x` line; do not move to `3.0.0-alpha`.
- **Frontend**: Svelte 5 (runes), TypeScript 7, Vite 8. Package manager: **bun**.
- **Editor**: CodeMirror 6, one view for all modes.
- **Rendering**: markdown-it + plugins, KaTeX, Mermaid (lazy), highlight.js, DOMPurify.
- **MCP**: `rmcp` (official Rust SDK) inside the Tauri process.

Many of these are newer majors than you may remember (TypeScript 7, Vite 8, Svelte 5,
markdown-it 15, mermaid 13, rmcp 3.x, vitest 5). **Never write an API from memory**: read the
installed package's types/README in `node_modules/` or `~/.cargo/registry/`, or the current
online docs, before using it.

## Commands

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

## Architecture

```
src/
  main.ts, App.svelte, app.css     entry, application shell, design tokens
  lib/
    core/        shared state and contracts (types, command registry, documents, settings,
                 workspace, ui-state, dialogs, events, editor-bridge, bootstrap)
    platform/    host abstraction: tauri.ts (real app, the IPC contract) and browser.ts (in-memory)
    i18n/        t() + locales/<en|fr>/<namespace>.ts (one namespace file per module)
    editor/      CodeMirror editor; editor/live/ = in-place live preview extension
    keymaps/     key sequence resolver, presets (VS Code, Sublime, JetBrains, Emacs, Vim), overrides
    markdown/    Markdown -> sanitised HTML pipeline, Preview component
    themes/      render themes (CSS scoped to .markdown-body) for preview and exports
    export/      HTML, PDF, DOCX, ODT, EPUB exporters, optional Pandoc
    mcp/         webview side of the MCP bridge
    ui/          application shell components (tabs, sidebar, status bar, palette, settings...)
src-tauri/src/
  lib.rs         app setup and command registration
  mcp/           MCP server (HTTP on localhost + stdio bridge mode)
  pdf/           webview print-to-PDF, one implementation per OS
```

### Rules every module follows

1. **Commands are the single dispatch point.** Anything a user can trigger is a command in
   `core/commands.svelte.ts`. Menus, buttons, the palette, key bindings and MCP tools all call
   `executeCommand(id)`. Command titles are i18n keys.
2. **No direct Tauri imports outside `platform/tauri.ts`.** Use `platform()`; anything new the
   frontend needs from the host is added to `platform/types.ts`, `tauri.ts` and `browser.ts`.
   `tauri.ts` documents the exact IPC contract that Rust implements.
3. **State lives in the core stores**: `documents` (tabs and text), `settings` (persisted,
   deeply reactive: read and assign `settings.value.*`), `workspace` (folder tree), `uiState`
   (ephemeral). Document text is read/written with `documents.getText/setText` or the
   `editorBridge()`.
4. **i18n**: no hard-coded user-facing strings. Add keys to your module's namespace file in
   both `locales/en/` and `locales/fr/` (same key set; a test compares them).
5. **Performance**: heavy dependencies (mermaid, katex, the exporters, highlight.js languages) are
   loaded with dynamic `import()` only when needed. Nothing is fetched from the network at
   runtime: no CDN, fonts and assets are bundled.
6. **Security**: rendered Markdown is always sanitised (DOMPurify). Opened documents are
   untrusted input and must never be able to run script or reach the IPC.
7. **Sizes in `rem`** in UI CSS (the root font size implements UI zoom). Colours and spacing
   come from the design tokens in `src/app.css`; both light and dark schemes
   (`html[data-theme]`) must look right.
8. **Tests**: pure logic gets vitest unit tests next to the code (`*.test.ts`). Rust logic
   gets `#[cfg(test)]` tests. `bun run check`, `bun run test` and `cargo check` must pass.
9. Files marked `CONTRACT` define interfaces other modules depend on: implement them, do not
   change exported names or signatures without updating every caller.

## Portable mode

If a file named `portable` (or `jsi-markdown.portable`) sits next to the executable, settings
are stored next to the executable instead of the OS config directory.
