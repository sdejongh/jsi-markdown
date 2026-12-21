/**
 * Commands owned by the core: files, tabs, layout, application.
 * Other modules register their own commands (`editor`, `export`, ...).
 */
import { getLocale, t } from "../i18n/index.svelte";
import { platform } from "../platform";
import { registerCommands, type Command } from "./commands.svelte";
import { documents } from "./documents.svelte";
import { shutdownRecovery } from "./recovery.svelte";
import { settings } from "./settings.svelte";
import type { ViewMode } from "./types";
import { uiState } from "./ui-state.svelte";
import { workspace } from "./workspace.svelte";

const VIEW_MODES: ViewMode[] = ["source", "split", "live", "preview"];
const ZOOM_MIN = 0.5;
const ZOOM_MAX = 3;

/** Open the bundled welcome guide (in the UI language) as an untitled document. */
export async function openWelcomeGuide(): Promise<void> {
  const module =
    getLocale() === "fr"
      ? await import("../../assets/welcome.fr.md?raw")
      : await import("../../assets/welcome.en.md?raw");
  documents.create(module.default, t("core.welcomeDocName"));
}

/** The zoom commands scale the document text (editor and preview), not the interface. */
function setZoom(value: number): void {
  settings.value.appearance.contentZoom = Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, value)) * 100) / 100;
}

function showPanel(panel: "files" | "outline" | "search"): void {
  const layout = settings.value.layout;
  if (layout.sidebarVisible && layout.sidebarPanel === panel) {
    layout.sidebarVisible = false;
    return;
  }
  layout.sidebarPanel = panel;
  layout.sidebarVisible = true;
}

/** Ask about unsaved documents, persist settings, then close the window. */
export async function quitApp(): Promise<boolean> {
  if (!(await documents.confirmUnsaved())) return false;
  await shutdownRecovery();
  await settings.flush().catch(() => {});
  await platform().quit();
  return true;
}

const hasDoc = () => documents.active !== null;

export function registerCoreCommands(): () => void {
  const commands: Command[] = [
    // --- File ---
    { id: "file.new", title: "core.cmd.file.new", category: "file", run: () => void documents.create() },
    { id: "file.open", title: "core.cmd.file.open", category: "file", run: () => documents.openWithDialog() },
    { id: "file.openFolder", title: "core.cmd.file.openFolder", category: "file", run: () => workspace.openFolderWithDialog() },
    {
      id: "file.closeFolder",
      title: "core.cmd.file.closeFolder",
      category: "file",
      enabled: () => workspace.root !== null,
      run: () => workspace.closeFolder(),
    },
    { id: "file.save", title: "core.cmd.file.save", category: "file", enabled: hasDoc, run: () => documents.save() },
    { id: "file.saveAs", title: "core.cmd.file.saveAs", category: "file", enabled: hasDoc, run: () => documents.saveAs() },
    { id: "file.saveAll", title: "core.cmd.file.saveAll", category: "file", enabled: hasDoc, run: () => documents.saveAll() },
    { id: "file.close", title: "core.cmd.file.close", category: "file", enabled: hasDoc, run: () => documents.close() },
    {
      id: "file.closeOthers",
      title: "core.cmd.file.closeOthers",
      category: "file",
      enabled: () => documents.list.length > 1,
      run: () => documents.closeOthers(),
    },
    { id: "file.closeAll", title: "core.cmd.file.closeAll", category: "file", enabled: hasDoc, run: () => documents.closeAll() },
    { id: "file.reopenClosed", title: "core.cmd.file.reopenClosed", category: "file", run: () => documents.reopenClosed() },
    {
      id: "file.reload",
      title: "core.cmd.file.reload",
      category: "file",
      enabled: () => !!documents.active?.path,
      run: () => documents.reload(),
    },
    {
      id: "file.reveal",
      title: "core.cmd.file.reveal",
      category: "file",
      enabled: () => !!documents.active?.path,
      run: () => platform().revealInFileManager(documents.active!.path!),
    },

    // --- View ---
    ...VIEW_MODES.map(
      (mode): Command => ({
        id: `view.mode.${mode}`,
        title: `core.cmd.view.mode.${mode}`,
        category: "view",
        run: () => void (settings.value.layout.viewMode = mode),
      }),
    ),
    {
      id: "view.cycleMode",
      title: "core.cmd.view.cycleMode",
      category: "view",
      run: () => {
        const index = VIEW_MODES.indexOf(settings.value.layout.viewMode);
        settings.value.layout.viewMode = VIEW_MODES[(index + 1) % VIEW_MODES.length];
      },
    },
    {
      id: "view.toggleSidebar",
      title: "core.cmd.view.toggleSidebar",
      category: "view",
      run: () => void (settings.value.layout.sidebarVisible = !settings.value.layout.sidebarVisible),
    },
    { id: "view.showFiles", title: "core.cmd.view.showFiles", category: "view", run: () => showPanel("files") },
    { id: "view.showOutline", title: "core.cmd.view.showOutline", category: "view", run: () => showPanel("outline") },
    {
      id: "view.collapseOutline",
      title: "core.cmd.view.collapseOutline",
      category: "view",
      enabled: hasDoc,
      run: () => {
        const id = documents.active?.id;
        if (id) uiState.setOutlineCollapsed(id, true);
      },
    },
    {
      id: "view.expandOutline",
      title: "core.cmd.view.expandOutline",
      category: "view",
      enabled: hasDoc,
      run: () => {
        const id = documents.active?.id;
        if (id) uiState.setOutlineCollapsed(id, false);
      },
    },
    { id: "view.showSearch", title: "core.cmd.view.showSearch", category: "view", run: () => showPanel("search") },
    {
      id: "view.toggleStatusBar",
      title: "core.cmd.view.toggleStatusBar",
      category: "view",
      run: () => void (settings.value.layout.statusBarVisible = !settings.value.layout.statusBarVisible),
    },
    {
      id: "view.toggleToolbar",
      title: "core.cmd.view.toggleToolbar",
      category: "view",
      run: () => void (settings.value.layout.toolbarVisible = !settings.value.layout.toolbarVisible),
    },
    { id: "view.toggleZen", title: "core.cmd.view.toggleZen", category: "view", run: () => void (uiState.zen = !uiState.zen) },
    { id: "view.nextTab", title: "core.cmd.view.nextTab", category: "view", run: () => documents.cycle(1) },
    { id: "view.previousTab", title: "core.cmd.view.previousTab", category: "view", run: () => documents.cycle(-1) },
    { id: "view.zoomIn", title: "core.cmd.view.zoomIn", category: "view", run: () => setZoom(settings.value.appearance.contentZoom + 0.1) },
    { id: "view.zoomOut", title: "core.cmd.view.zoomOut", category: "view", run: () => setZoom(settings.value.appearance.contentZoom - 0.1) },
    { id: "view.zoomReset", title: "core.cmd.view.zoomReset", category: "view", run: () => setZoom(1) },
    {
      id: "view.toggleTheme",
      title: "core.cmd.view.toggleTheme",
      category: "view",
      run: () => void (settings.value.appearance.theme = uiState.resolvedTheme === "dark" ? "light" : "dark"),
    },

    // --- Application ---
    { id: "app.commandPalette", title: "core.cmd.app.commandPalette", category: "app", hidden: true, run: () => uiState.openModal("commandPalette") },
    { id: "app.quickOpen", title: "core.cmd.app.quickOpen", category: "app", run: () => uiState.openModal("quickOpen") },
    { id: "app.settings", title: "core.cmd.app.settings", category: "app", run: () => uiState.openModal("settings") },
    { id: "app.keybindings", title: "core.cmd.app.keybindings", category: "app", run: () => uiState.openModal("settings", "keybindings") },
    { id: "app.welcomeGuide", title: "core.cmd.app.welcomeGuide", category: "app", run: () => openWelcomeGuide() },
    { id: "app.about", title: "core.cmd.app.about", category: "app", run: () => uiState.openModal("about") },
    { id: "app.quit", title: "core.cmd.app.quit", category: "app", run: () => quitApp() },
    {
      id: "app.mcp.toggle",
      title: "core.cmd.app.mcp.toggle",
      category: "app",
      run: () => void (settings.value.mcp.enabled = !settings.value.mcp.enabled),
    },

    // --- Export ---
    { id: "export.dialog", title: "core.cmd.export.dialog", category: "export", enabled: hasDoc, run: () => uiState.openModal("export") },
  ];
  return registerCommands(commands);
}
