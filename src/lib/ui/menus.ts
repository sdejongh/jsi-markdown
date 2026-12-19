/** Menu definitions shared by the top bar, tabs and status bar. */
import { getCommand, isCommandEnabled } from "../core/commands.svelte";
import { notify } from "../core/dialogs";
import { documents, type Doc } from "../core/documents.svelte";
import { settings } from "../core/settings.svelte";
import { uiState } from "../core/ui-state.svelte";
import { t } from "../i18n/index.svelte";
import { platform } from "../platform";
import {
  BookOpen,
  Bot,
  Command,
  Copy,
  ExternalLink,
  FilePlus,
  FileText,
  FolderOpen,
  FolderX,
  Keyboard,
  Moon,
  Search,
  Settings,
  Sun,
  X,
} from "./icons";
import type { IconComponent } from "./icons";
import type { MenuAction, MenuEntry } from "./menu.svelte";
import { copyText, runCommand, shortcutFor } from "./shortcuts";

const separator: MenuEntry = { kind: "separator" };

/** A menu item bound to a registered command (title, shortcut and enabled state from the registry). */
export function commandItem(id: string, options: { icon?: IconComponent; label?: string; checked?: boolean } = {}): MenuAction {
  const command = getCommand(id);
  return {
    label: options.label ?? (command ? t(command.title) : id),
    icon: options.icon,
    shortcut: shortcutFor(id),
    disabled: !command || !isCommandEnabled(id),
    checked: options.checked,
    run: () => runCommand(id),
  };
}

export function overflowMenu(): MenuEntry[] {
  const layout = settings.value.layout;
  const dark = uiState.resolvedTheme === "dark";
  return [
    commandItem("file.new", { icon: FilePlus }),
    commandItem("file.open", { icon: FileText }),
    commandItem("file.openFolder", { icon: FolderOpen }),
    commandItem("file.closeFolder", { icon: FolderX }),
    commandItem("file.save"),
    commandItem("file.saveAs"),
    commandItem("file.saveAll"),
    separator,
    commandItem("app.commandPalette", { icon: Command, label: t("ui.menu.commandPalette") }),
    commandItem("app.quickOpen", { icon: Search }),
    separator,
    { kind: "heading", label: t("ui.menu.view") },
    commandItem("view.toggleSidebar", { label: t("ui.menu.sidebar"), checked: layout.sidebarVisible }),
    commandItem("view.toggleToolbar", { label: t("ui.menu.toolbar"), checked: layout.toolbarVisible }),
    commandItem("view.toggleStatusBar", { label: t("ui.menu.statusBar"), checked: layout.statusBarVisible }),
    commandItem("view.toggleZen", { label: t("ui.menu.zen"), checked: uiState.zen }),
    commandItem("view.toggleTheme", { icon: dark ? Sun : Moon, label: dark ? t("ui.menu.lightTheme") : t("ui.menu.darkTheme") }),
    commandItem("view.zoomIn"),
    commandItem("view.zoomOut"),
    commandItem("view.zoomReset"),
    separator,
    commandItem("app.mcp.toggle", { icon: Bot, label: t("ui.menu.mcp"), checked: settings.value.mcp.enabled }),
    commandItem("app.keybindings", { icon: Keyboard }),
    commandItem("app.settings", { icon: Settings }),
    commandItem("app.welcomeGuide", { icon: BookOpen }),
    commandItem("app.about"),
    separator,
    commandItem("app.quit"),
  ];
}

async function copyPath(path: string): Promise<void> {
  if (await copyText(path)) notify("success", t("ui.notice.pathCopied"));
}

export function tabContextMenu(doc: Doc): MenuEntry[] {
  const others = documents.list.length > 1;
  const index = documents.list.findIndex((d) => d.id === doc.id);
  return [
    { label: t("ui.tab.close"), icon: X, shortcut: doc.id === documents.activeId ? shortcutFor("file.close") : null, run: () => documents.close(doc.id) },
    { label: t("ui.tab.closeOthers"), disabled: !others, run: () => documents.closeOthers(doc.id) },
    {
      label: t("ui.tab.closeRight"),
      disabled: index === documents.list.length - 1,
      run: async () => {
        for (const other of documents.list.slice(index + 1)) if (!(await documents.close(other.id))) return;
      },
    },
    { label: t("ui.tab.closeAll"), run: () => documents.closeAll() },
    separator,
    { label: t("ui.tab.copyPath"), icon: Copy, disabled: !doc.path, run: () => doc.path && copyPath(doc.path) },
    {
      label: t("ui.tab.reveal"),
      icon: ExternalLink,
      disabled: !doc.path,
      run: () => doc.path && platform().revealInFileManager(doc.path),
    },
  ];
}

export { copyPath };
