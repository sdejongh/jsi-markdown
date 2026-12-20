/**
 * Application startup: wires the platform, settings, commands, key bindings,
 * MCP bridge and session restore together. Called once from `main.ts`
 * before the UI is mounted.
 */
import { registerEditorCommands } from "../editor";
import { registerExportCommands } from "../export";
import { setLocale, t } from "../i18n/index.svelte";
import { initKeymaps } from "../keymaps";
import { initMcp } from "../mcp";
import { initPlatform, platform } from "../platform";
import { openWelcomeGuide, quitApp, registerCoreCommands } from "./app-commands";
import { documents } from "./documents.svelte";
import { isMarkdownPath } from "./paths";
import { settings } from "./settings.svelte";
import { uiState } from "./ui-state.svelte";
import { notify } from "./dialogs";
import { restoreBackups, shutdownRecovery, startRecovery } from "./recovery.svelte";
import { dispatchFileDrag } from "./file-drop";
import { isImagePath } from "./image-import";
import { workspace } from "./workspace.svelte";

/** Open files and/or a folder handed to the app (command line, second instance, files dropped outside the editor). */
export async function openPaths(paths: string[]): Promise<void> {
  for (const path of paths) {
    try {
      const stat = await platform().stat(path);
      if (stat.isDir) await workspace.openFolder(path);
      else if (stat.isFile) await documents.open(path);
    } catch (error) {
      console.warn(`[bootstrap] cannot open ${path}`, error);
    }
  }
}

async function restoreSession(initialPaths: string[]): Promise<void> {
  const { workspace: saved } = settings.value;
  if (saved.restoreSession) {
    const session = $state.snapshot(saved.session);
    if (saved.folder && !initialPaths.length) await workspace.openFolder(saved.folder);
    for (const path of session.paths) {
      if ((await platform().stat(path).catch(() => null))?.isFile) await documents.open(path, { activate: false });
    }
    const active = session.active ? documents.byPath(session.active) : null;
    if (active) documents.setActive(active.id);
  }
  if (initialPaths.length) await openPaths(initialPaths);
}

function startEffects(): void {
  const darkQuery = globalThis.matchMedia?.("(prefers-color-scheme: dark)");
  let systemDark = $state(darkQuery?.matches ?? false);
  darkQuery?.addEventListener("change", (event) => (systemDark = event.matches));

  $effect.root(() => {
    // UI colour scheme -> <html data-theme="light|dark">
    $effect(() => {
      const choice = settings.value.appearance.theme;
      const resolved = choice === "system" ? (systemDark ? "dark" : "light") : choice;
      uiState.resolvedTheme = resolved;
      document.documentElement.dataset.theme = resolved;
    });

    // UI zoom -> root font size (all UI sizes are in rem)
    $effect(() => {
      document.documentElement.style.fontSize = `${settings.value.appearance.zoom * 100}%`;
    });

    $effect(() => setLocale(settings.value.locale));

    // Window title
    $effect(() => {
      const doc = documents.active;
      const title = doc ? `${doc.dirty ? "● " : ""}${doc.name} — JSI Markdown` : "JSI Markdown";
      void platform().setWindowTitle(title);
    });

    // Session persistence
    $effect(() => {
      const paths = documents.list.flatMap((doc) => (doc.path ? [doc.path] : []));
      const active = documents.active?.path ?? null;
      settings.value.workspace.session = { paths, active };
    });

    // Autosave after a delay
    $effect(() => {
      if (settings.value.editor.autosave !== "afterDelay") return;
      const delay = Math.max(250, settings.value.editor.autosaveDelay);
      const pending = documents.list.filter((doc) => doc.dirty && doc.path).map((doc) => [doc.id, doc.version] as const);
      if (!pending.length) return;
      const timer = setTimeout(() => {
        for (const [id] of pending) void documents.save(id);
      }, delay);
      return () => clearTimeout(timer);
    });
  });

  // Autosave when the window loses focus
  globalThis.addEventListener?.("blur", () => {
    if (settings.value.editor.autosave !== "onFocusChange") return;
    for (const doc of documents.list) if (doc.dirty && doc.path) void documents.save(doc.id);
  });
}

export async function bootstrap(): Promise<void> {
  const host = await initPlatform();
  await settings.init();
  setLocale(settings.value.locale);

  registerCoreCommands();
  registerEditorCommands();
  registerExportCommands();
  initKeymaps();
  initMcp();
  startEffects();

  const info = await host.appInfo().catch(() => null);
  await host.onCloseRequested(async () => {
    if (!(await documents.confirmUnsaved())) return false;
    await shutdownRecovery();
    await settings.flush().catch(() => {});
    return true;
  });
  await host.onOpenPaths((paths) => void openPaths(paths));
  await host.onFileDrag((event) =>
    dispatchFileDrag(event, (paths) => {
      // An image dropped outside the editor is not a document: never open it as text.
      const openable = paths.filter((path) => !isImagePath(path));
      if (openable.length < paths.length) notify("info", t("core.imageDrop.outside"));
      void openPaths(openable);
    }),
  );
  await restoreSession(info?.initialPaths ?? []);
  // Unsaved documents left by an unexpected exit; the backups start once they are back.
  await restoreBackups();
  startRecovery();

  // First launch of the desktop app: open the welcome guide once.
  if (host.kind === "tauri" && !settings.value.workspace.welcomeShown) {
    settings.value.workspace.welcomeShown = true;
    if (documents.list.length === 0) await openWelcomeGuide().catch((error) => console.warn("[bootstrap] welcome guide", error));
  }

  // Browser preview: show the in-memory demo content so there is something to look at.
  if (host.kind === "browser" && documents.list.length === 0) {
    await workspace.openFolder("/demo");
    await documents.open("/demo/README.md");
  }
}

export { quitApp, isMarkdownPath };
