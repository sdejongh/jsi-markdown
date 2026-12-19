/**
 * The opened folder (file tree shown in the sidebar).
 * Directories are loaded lazily, one level at a time.
 */
import { t } from "../i18n/index.svelte";
import { platform } from "../platform";
import { ask, notify } from "./dialogs";
import { documents } from "./documents.svelte";
import { basename, dirname, joinPath } from "./paths";
import { settings } from "./settings.svelte";

export interface TreeNode {
  name: string;
  path: string;
  isDir: boolean;
  expanded: boolean;
  /** null = not loaded yet. */
  children: TreeNode[] | null;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

class WorkspaceStore {
  /** Root of the opened folder, or null when no folder is open. */
  root = $state<TreeNode | null>(null);
  /** Hide dot-files and common build folders in the tree. */
  showHidden = $state(false);
  #unwatch: (() => void) | null = null;
  #refreshTimer: ReturnType<typeof setTimeout> | null = null;
  #pendingRefresh = new Set<string>();

  get folder(): string | null {
    return this.root?.path ?? null;
  }

  async openFolderWithDialog(): Promise<void> {
    const path = await platform().pickFolder(this.folder ?? undefined);
    if (path) await this.openFolder(path);
  }

  async openFolder(path: string): Promise<boolean> {
    try {
      const entries = await platform().readDir(path);
      this.#unwatch?.();
      this.#unwatch = null;
      this.root = {
        name: basename(path) || path,
        path,
        isDir: true,
        expanded: true,
        children: entries.map((entry) => ({ ...entry, expanded: false, children: null })),
      };
      settings.value.workspace.folder = path;
      settings.addRecentFolder(path);
      settings.value.layout.sidebarVisible = true;
      try {
        this.#unwatch = await platform().watch(path, true, (paths) => this.#onChange(paths));
      } catch (error) {
        console.warn("[workspace] cannot watch folder", error);
      }
      return true;
    } catch (error) {
      notify("error", t("core.error.folder", { name: basename(path) }), errorMessage(error));
      return false;
    }
  }

  /**
   * Close the folder and the documents opened from it (unsaved ones are asked about
   * first). Resolves to false, leaving everything as it was, when the user cancels.
   */
  async closeFolder(): Promise<boolean> {
    const folder = this.folder;
    if (folder && !(await documents.closeInside(folder))) return false;
    this.#unwatch?.();
    this.#unwatch = null;
    this.root = null;
    settings.value.workspace.folder = null;
    return true;
  }

  /** Find a loaded node by path. */
  find(path: string, from: TreeNode | null = this.root): TreeNode | null {
    if (!from) return null;
    if (from.path === path) return from;
    for (const child of from.children ?? []) {
      if (path === child.path) return child;
      if (child.isDir && (path.startsWith(child.path + "/") || path.startsWith(child.path + "\\"))) {
        return this.find(path, child);
      }
    }
    return null;
  }

  async toggle(node: TreeNode): Promise<void> {
    if (!node.isDir) return;
    if (!node.expanded && node.children === null) await this.#load(node);
    node.expanded = !node.expanded;
  }

  /** Reload the children of a directory, preserving the expanded state of sub-directories. */
  async refresh(path: string | null = this.folder): Promise<void> {
    const node = path ? this.find(path) : null;
    if (node?.isDir) await this.#load(node);
  }

  async #load(node: TreeNode): Promise<void> {
    try {
      const entries = await platform().readDir(node.path);
      const previous = new Map((node.children ?? []).map((child) => [child.path, child]));
      node.children = entries.map((entry) => {
        const old = previous.get(entry.path);
        return old && old.isDir === entry.isDir ? old : { ...entry, expanded: false, children: null };
      });
    } catch (error) {
      console.warn(`[workspace] cannot read ${node.path}`, error);
      node.children = [];
    }
  }

  #onChange(paths: string[]): void {
    for (const path of paths) this.#pendingRefresh.add(dirname(path));
    if (this.#refreshTimer) return;
    this.#refreshTimer = setTimeout(async () => {
      this.#refreshTimer = null;
      const dirs = [...this.#pendingRefresh];
      this.#pendingRefresh.clear();
      for (const dir of dirs) {
        const node = this.find(dir);
        if (node?.isDir && node.children !== null) await this.#load(node);
      }
    }, 150);
  }

  // --- File operations (paths are absolute) ---------------------------------

  /** Create an empty file in `dir` and open it. Returns its path, or null on failure. */
  async createFile(dir: string, name: string): Promise<string | null> {
    const path = joinPath(dir, name.includes(".") ? name : `${name}.md`);
    try {
      if ((await platform().stat(path)).exists) throw new Error("A file with this name already exists");
      await platform().writeTextFile(path, "");
      await this.refresh(dir);
      await documents.open(path);
      return path;
    } catch (error) {
      notify("error", t("core.error.fileOp"), errorMessage(error));
      return null;
    }
  }

  async createFolder(dir: string, name: string): Promise<string | null> {
    const path = joinPath(dir, name);
    try {
      await platform().createDir(path);
      await this.refresh(dir);
      return path;
    } catch (error) {
      notify("error", t("core.error.fileOp"), errorMessage(error));
      return null;
    }
  }

  async rename(path: string, newName: string): Promise<string | null> {
    const target = joinPath(dirname(path), newName);
    if (target === path) return path;
    try {
      if ((await platform().stat(target)).exists) throw new Error("A file with this name already exists");
      await platform().rename(path, target);
      documents.handleRenamed(path, target);
      await this.refresh(dirname(path));
      return target;
    } catch (error) {
      notify("error", t("core.error.fileOp"), errorMessage(error));
      return null;
    }
  }

  /** Delete a file or folder after confirmation. */
  async remove(path: string): Promise<boolean> {
    const answer = await ask({
      title: t("core.dialog.delete.title"),
      message: t("core.dialog.delete.message", { name: basename(path) }),
      buttons: [
        { id: "delete", label: t("core.dialog.delete.confirm"), kind: "danger" },
        { id: "cancel", label: t("core.dialog.cancel") },
      ],
      cancelId: "cancel",
    });
    if (answer !== "delete") return false;
    try {
      await platform().remove(path);
      for (const doc of [...documents.list]) {
        if (doc.path === path || doc.path?.startsWith(path + "/") || doc.path?.startsWith(path + "\\")) {
          await documents.close(doc.id, { force: true });
        }
      }
      await this.refresh(dirname(path));
      return true;
    } catch (error) {
      notify("error", t("core.error.fileOp"), errorMessage(error));
      return false;
    }
  }
}

export const workspace = new WorkspaceStore();
