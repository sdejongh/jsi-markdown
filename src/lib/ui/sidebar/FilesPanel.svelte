<script lang="ts">
  import { tick } from "svelte";
  import { promptText } from "../../core/dialogs";
  import { documents } from "../../core/documents.svelte";
  import { basename, dirname, extname, isMarkdownPath } from "../../core/paths";
  import { workspace, type TreeNode } from "../../core/workspace.svelte";
  import { t } from "../../i18n/index.svelte";
  import { platform } from "../../platform";
  import {
    ChevronRight,
    ChevronsDownUp,
    Copy,
    ExternalLink,
    File,
    FilePlus,
    FileText,
    Folder,
    FolderOpen,
    FolderPlus,
    FolderX,
    Pencil,
    RefreshCw,
    Trash,
    X,
  } from "../icons";
  import Button from "../kit/Button.svelte";
  import IconButton from "../kit/IconButton.svelte";
  import { menuStore, type MenuEntry } from "../menu.svelte";
  import { copyPath } from "../menus";
  import { runCommand } from "../shortcuts";
  import { flattenTree, treeKeyAction, typeAheadIndex } from "../tree-nav";

  /** Plain-text formats that open fine in the editor even though they are not Markdown. */
  const TEXT_EXTENSIONS = new Set([".txt", ".json", ".yaml", ".yml", ".toml", ".css", ".html", ".csv", ".xml", ".ini", ".log"]);

  const root = $derived(workspace.root);
  const rows = $derived(root?.children ? flattenTree(root.children) : []);
  const activePath = $derived(documents.active?.path ?? null);

  let tree: HTMLDivElement | undefined = $state();
  let focusedPath = $state<string | null>(null);
  let renaming = $state<{ path: string; value: string } | null>(null);
  let typeAhead = "";
  let typeAheadTimer: ReturnType<typeof setTimeout> | null = null;

  const focusedIndex = $derived.by(() => {
    const index = rows.findIndex((row) => row.node.path === (focusedPath ?? activePath));
    return index < 0 ? 0 : index;
  });

  function canOpen(node: TreeNode): boolean {
    return !node.isDir && (isMarkdownPath(node.path) || TEXT_EXTENSIONS.has(extname(node.path)));
  }

  async function focusRow(index: number) {
    const row = rows[index];
    if (!row) return;
    focusedPath = row.node.path;
    await tick();
    tree?.querySelector<HTMLElement>(`[data-index="${index}"]`)?.focus();
  }

  async function activate(node: TreeNode) {
    if (node.isDir) await workspace.toggle(node);
    else if (canOpen(node)) await documents.open(node.path);
  }

  function onkeydown(event: KeyboardEvent) {
    if (renaming) return;
    const index = focusedIndex;
    const node = rows[index]?.node;
    if (event.key === "F2" && node) {
      event.preventDefault();
      startRename(node);
      return;
    }
    if (event.key === "Delete" && node) {
      event.preventDefault();
      void workspace.remove(node.path);
      return;
    }
    if ((event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) && node) {
      event.preventDefault();
      const element = tree?.querySelector<HTMLElement>(`[data-index="${index}"]`);
      const rect = element?.getBoundingClientRect();
      menuStore.open({ items: nodeMenu(node), x: (rect?.left ?? 0) + 24, y: rect?.bottom ?? 0, returnFocus: element });
      return;
    }
    const action = treeKeyAction(rows, index, event.key);
    if (action) {
      event.preventDefault();
      const target = rows[action.index].node;
      if (action.type === "focus") void focusRow(action.index);
      else if (action.type === "expand" || action.type === "collapse") void workspace.toggle(target);
      else void activate(target);
      return;
    }
    // Type-ahead navigation
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      typeAhead += event.key;
      if (typeAheadTimer) clearTimeout(typeAheadTimer);
      typeAheadTimer = setTimeout(() => (typeAhead = ""), 700);
      const match = typeAheadIndex(rows, typeAhead.length > 1 ? index - 1 : index, typeAhead, (n) => n.name);
      if (match >= 0) void focusRow(match);
      event.preventDefault();
    }
  }

  /** Directory in which "new file/folder" creates things for a given node. */
  function targetDir(node: TreeNode | null): string | null {
    if (!node) return workspace.folder;
    return node.isDir ? node.path : dirname(node.path);
  }

  function validateName(value: string): string | null {
    const name = value.trim();
    if (!name) return t("ui.files.error.empty");
    if (/[\\/:*?"<>|]/.test(name)) return t("ui.files.error.invalid");
    if (name === "." || name === "..") return t("ui.files.error.invalid");
    return null;
  }

  async function ensureExpanded(dir: string) {
    const node = workspace.find(dir);
    if (node?.isDir && !node.expanded) await workspace.toggle(node);
  }

  async function newFile(node: TreeNode | null = null) {
    const dir = targetDir(node);
    if (!dir) return;
    const name = await promptText({
      title: t("ui.files.newFile"),
      label: t("ui.files.nameLabel"),
      placeholder: t("ui.files.newFilePlaceholder"),
      confirmLabel: t("ui.files.create"),
      validate: validateName,
    });
    if (!name) return;
    await ensureExpanded(dir);
    const path = await workspace.createFile(dir, name.trim());
    if (path) focusedPath = path;
  }

  async function newFolder(node: TreeNode | null = null) {
    const dir = targetDir(node);
    if (!dir) return;
    const name = await promptText({
      title: t("ui.files.newFolder"),
      label: t("ui.files.nameLabel"),
      confirmLabel: t("ui.files.create"),
      validate: validateName,
    });
    if (!name) return;
    await ensureExpanded(dir);
    const path = await workspace.createFolder(dir, name.trim());
    if (path) focusedPath = path;
  }

  function startRename(node: TreeNode) {
    renaming = { path: node.path, value: node.name };
  }

  async function commitRename() {
    const current = renaming;
    renaming = null;
    if (!current) return;
    const name = current.value.trim();
    if (!name || name === basename(current.path) || validateName(name)) {
      void focusRow(rows.findIndex((row) => row.node.path === current.path));
      return;
    }
    const target = await workspace.rename(current.path, name);
    if (target) {
      focusedPath = target;
      await tick();
      void focusRow(rows.findIndex((row) => row.node.path === target));
    }
  }

  function selectStem(input: HTMLInputElement) {
    const dot = input.value.lastIndexOf(".");
    input.focus();
    input.setSelectionRange(0, dot > 0 ? dot : input.value.length);
  }

  function collapseAll() {
    const collapse = (nodes: TreeNode[] | null) => {
      for (const node of nodes ?? []) {
        if (node.isDir) {
          node.expanded = false;
          collapse(node.children);
        }
      }
    };
    collapse(root?.children ?? null);
  }

  function nodeMenu(node: TreeNode): MenuEntry[] {
    const entries: MenuEntry[] = [];
    if (canOpen(node)) entries.push({ label: t("ui.files.open"), icon: FileText, run: () => documents.open(node.path) }, { kind: "separator" });
    entries.push(
      { label: t("ui.files.newFile"), icon: FilePlus, run: () => newFile(node) },
      { label: t("ui.files.newFolder"), icon: FolderPlus, run: () => newFolder(node) },
      { kind: "separator" },
      { label: t("ui.files.rename"), icon: Pencil, shortcut: "F2", run: () => startRename(node) },
      { label: t("ui.files.delete"), icon: Trash, danger: true, run: () => workspace.remove(node.path) },
      { kind: "separator" },
      { label: t("ui.files.copyPath"), icon: Copy, run: () => copyPath(node.path) },
      { label: t("ui.files.reveal"), icon: ExternalLink, run: () => platform().revealInFileManager(node.path) },
    );
    return entries;
  }

  function rootMenu(event: MouseEvent) {
    if (!root) return;
    menuStore.openAt(event, [
      { label: t("ui.files.newFile"), icon: FilePlus, run: () => newFile() },
      { label: t("ui.files.newFolder"), icon: FolderPlus, run: () => newFolder() },
      { kind: "separator" },
      { label: t("ui.files.refresh"), icon: RefreshCw, run: () => workspace.refresh() },
      { label: t("ui.files.reveal"), icon: ExternalLink, run: () => platform().revealInFileManager(root.path) },
      { kind: "separator" },
      { label: t("ui.files.closeFolder"), icon: FolderX, run: () => runCommand("file.closeFolder") },
    ]);
  }
</script>

{#if root}
  <div class="header">
    <span class="title" title={root.path}>{root.name}</span>
    <div class="tools">
      <IconButton icon={FilePlus} size="sm" label={t("ui.files.newFile")} onclick={() => newFile(rows[focusedIndex]?.node ?? null)} />
      <IconButton icon={FolderPlus} size="sm" label={t("ui.files.newFolder")} onclick={() => newFolder(rows[focusedIndex]?.node ?? null)} />
      <IconButton icon={RefreshCw} size="sm" label={t("ui.files.refresh")} onclick={() => workspace.refresh()} />
      <IconButton icon={ChevronsDownUp} size="sm" label={t("ui.files.collapseAll")} onclick={collapseAll} />
      <IconButton icon={FolderX} size="sm" label={t("ui.files.closeFolder")} onclick={() => runCommand("file.closeFolder")} />
    </div>
  </div>
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div bind:this={tree} class="tree" role="tree" aria-label={t("ui.files.treeLabel")} tabindex="-1" {onkeydown} oncontextmenu={rootMenu}>
    {#each rows as row, index (row.node.path)}
      {@const node = row.node}
      {@const active = node.path === activePath}
      <div
        class="row"
        class:active
        class:dim={!node.isDir && !isMarkdownPath(node.path)}
        class:md={!node.isDir && isMarkdownPath(node.path)}
        role="treeitem"
        aria-level={row.depth + 1}
        aria-expanded={node.isDir ? node.expanded : undefined}
        aria-selected={active}
        aria-label={node.name}
        tabindex={index === focusedIndex ? 0 : -1}
        data-index={index}
        style:padding-left="{0.375 + row.depth * 0.875}rem"
        title={node.path}
        onclick={() => {
          focusedPath = node.path;
          void activate(node);
        }}
        oncontextmenu={(event) => {
          focusedPath = node.path;
          menuStore.openAt(event, nodeMenu(node), node.name);
        }}
        onkeydown={() => {}}
      >
        {#if row.depth > 0}
          {#each Array.from({ length: row.depth }) as _, level (level)}
            <span class="guide" style:left="{0.8125 + level * 0.875}rem" aria-hidden="true"></span>
          {/each}
        {/if}
        <span class="twisty" class:open={node.isDir && node.expanded} aria-hidden="true">
          {#if node.isDir}<ChevronRight strokeWidth={2} />{/if}
        </span>
        <span class="icon" aria-hidden="true">
          {#if node.isDir}
            {#if node.expanded}<FolderOpen strokeWidth={1.75} />{:else}<Folder strokeWidth={1.75} />{/if}
          {:else if isMarkdownPath(node.path)}
            <FileText strokeWidth={1.75} />
          {:else}
            <File strokeWidth={1.75} />
          {/if}
        </span>
        {#if renaming?.path === node.path}
          <input
            class="rename"
            bind:value={renaming.value}
            aria-label={t("ui.files.rename")}
            use:selectStem
            onclick={(event) => event.stopPropagation()}
            onkeydown={(event) => {
              event.stopPropagation();
              if (event.key === "Enter") void commitRename();
              else if (event.key === "Escape") {
                renaming = null;
                void focusRow(index);
              }
            }}
            onblur={() => void commitRename()}
          />
        {:else}
          <span class="name">{node.name}</span>
        {/if}
      </div>
    {/each}
    {#if rows.length === 0}
      <p class="empty-folder">{t("ui.files.emptyFolder")}</p>
    {/if}
  </div>
{:else}
  <div class="empty">
    <FolderOpen class="empty-icon" strokeWidth={1.5} aria-hidden="true" />
    <p>{t("ui.files.noFolder")}</p>
    <Button variant="primary" size="sm" onclick={() => runCommand("file.openFolder")}>{t("ui.files.openFolder")}</Button>
  </div>
{/if}

<style>
  .header {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    height: 1.875rem;
    padding: 0 var(--space-1) 0 var(--space-3);
    flex: none;
  }
  .title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--color-text-muted);
    font-size: var(--font-size-xs);
    font-weight: 600;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }
  .tools {
    display: flex;
  }
  .tree {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 0 var(--space-1) var(--space-3);
  }
  .row {
    position: relative;
    display: flex;
    align-items: center;
    gap: 0.25rem;
    height: 1.625rem;
    padding-right: var(--space-2);
    border-radius: var(--radius-sm);
    color: var(--color-text);
    font-size: var(--font-size-md);
    user-select: none;
    white-space: nowrap;
  }
  .row:hover {
    background: var(--color-bg-hover);
  }
  .row.active {
    background: var(--color-accent-subtle);
    color: var(--color-text);
  }
  .row.active .icon {
    color: var(--color-accent);
  }
  .row:focus-visible {
    outline-offset: -2px;
  }
  .row.dim {
    color: var(--color-text-faint);
  }
  .guide {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 1px;
    background: var(--color-separator);
  }
  .twisty {
    display: grid;
    place-items: center;
    width: 0.875rem;
    flex: none;
    color: var(--color-text-faint);
    transition: transform var(--duration-fast) var(--ease-out);
  }
  .twisty.open {
    transform: rotate(90deg);
  }
  .twisty :global(svg) {
    width: 0.75rem;
    height: 0.75rem;
  }
  .icon {
    display: grid;
    place-items: center;
    flex: none;
    color: var(--color-text-faint);
  }
  .icon :global(svg) {
    width: var(--size-icon-sm);
    height: var(--size-icon-sm);
  }
  .md .icon {
    color: var(--color-text-muted);
  }
  .name {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .rename {
    flex: 1;
    min-width: 0;
    height: 1.375rem;
    padding: 0 0.25rem;
    border: 1px solid var(--color-focus-ring);
    border-radius: var(--radius-sm);
    background: var(--color-bg-input);
    font-size: var(--font-size-md);
    outline: none;
  }
  .empty-folder {
    margin: var(--space-2) var(--space-3);
    color: var(--color-text-faint);
  }
  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-8) var(--space-4);
    text-align: center;
  }
  .empty :global(.empty-icon) {
    width: 2rem;
    height: 2rem;
    color: var(--color-text-faint);
  }
  .empty p {
    margin: 0;
    color: var(--color-text-muted);
  }
</style>
