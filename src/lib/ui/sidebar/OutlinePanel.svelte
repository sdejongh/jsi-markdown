<script lang="ts">
  import { tick } from "svelte";
  import { executeCommand } from "../../core/commands.svelte";
  import { documents } from "../../core/documents.svelte";
  import { editorBridge } from "../../core/editor-bridge";
  import { emit } from "../../core/events";
  import type { OutlineItem } from "../../core/types";
  import { uiState } from "../../core/ui-state.svelte";
  import { t } from "../../i18n/index.svelte";
  import { extractOutline } from "../../markdown";
  import { ChevronRight, ChevronsDownUp, ChevronsUpDown, ListTree } from "../icons";
  import IconButton from "../kit/IconButton.svelte";
  import { currentSection, hasChildren, nearestVisibleRow, visibleRows } from "../outline";
  import { treeKeyAction } from "../tree-nav";

  const doc = $derived(documents.active);
  let items = $state.raw<OutlineItem[]>([]);
  let list: HTMLUListElement | undefined = $state();
  let computedFor: string | null = null;

  // Recompute on edits, debounced; immediately when switching documents.
  $effect(() => {
    const current = doc;
    if (!current) {
      items = [];
      computedFor = null;
      return;
    }
    const id = current.id;
    void current.version;
    const timer = setTimeout(
      () => {
        try {
          items = extractOutline(documents.getText(id));
        } catch (error) {
          console.warn("[outline] extraction failed", error);
          items = [];
        }
        computedFor = id;
      },
      computedFor === id ? 300 : 0,
    );
    return () => clearTimeout(timer);
  });

  const minLevel = $derived(items.reduce((min, item) => Math.min(min, item.level), 6));
  const docId = $derived(doc?.id ?? "");
  const rows = $derived(visibleRows(items, (item) => uiState.isOutlineCollapsed(docId, item.id)));
  const anyParent = $derived(items.some((_, index) => hasChildren(items, index)));
  const currentItem = $derived(uiState.cursor ? currentSection(items, uiState.cursor.line) : -1);
  // The current section, or its collapsed ancestor when it is folded away.
  const current = $derived(nearestVisibleRow(rows, items, currentItem));
  const tabbable = $derived(Math.max(0, current));

  // Keep the current section visible.
  $effect(() => {
    if (current < 0 || !list) return;
    list.querySelector<HTMLElement>(`[data-index="${current}"]`)?.scrollIntoView({ block: "nearest" });
  });

  function reveal(item: OutlineItem) {
    const bridge = editorBridge();
    bridge?.revealLine(item.line + 1);
    bridge?.focus();
    // The editor is hidden in reading mode: the preview has to follow by itself.
    if (doc) emit("preview:reveal", { docId: doc.id, line: item.line });
  }

  async function focusRow(index: number) {
    await tick();
    list?.querySelector<HTMLElement>(`[data-index="${index}"]`)?.focus();
  }

  /** Fold or unfold one heading; folding moves focus to it when it was inside the hidden part. */
  function toggle(item: OutlineItem, rowIndex: number) {
    uiState.toggleOutlineHeading(docId, item.id);
    void focusRow(rowIndex);
  }

  function onkeydown(event: KeyboardEvent) {
    const target = (event.target as HTMLElement).closest<HTMLElement>("[data-index]");
    if (!target) return;
    const index = Number(target.dataset.index ?? -1);
    const action = treeKeyAction(rows, index, event.key);
    if (!action) return;
    event.preventDefault();
    const row = rows[action.index];
    if (action.type === "focus") void focusRow(action.index);
    else if (action.type === "expand" || action.type === "collapse") toggle(items[row.item], action.index);
    else reveal(items[row.item]);
  }
</script>

{#if items.length}
  <div class="header">
    <span class="title">{t("ui.sidebar.outline")}</span>
    <div class="tools">
      <IconButton
        icon={ChevronsUpDown}
        size="sm"
        label={t("ui.outline.expandAll")}
        command="view.expandOutline"
        disabled={!anyParent}
        onclick={() => void executeCommand("view.expandOutline")}
      />
      <IconButton
        icon={ChevronsDownUp}
        size="sm"
        label={t("ui.outline.collapseAll")}
        command="view.collapseOutline"
        disabled={!anyParent}
        onclick={() => void executeCommand("view.collapseOutline")}
      />
    </div>
  </div>
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <ul bind:this={list} class="outline" role="tree" aria-label={t("ui.outline.label")} {onkeydown}>
    {#each rows as row, index (row.item)}
      {@const item = items[row.item]}
      <li
        class="item level-{item.level}"
        class:current={index === current}
        role="treeitem"
        aria-selected="false"
        aria-level={item.level - minLevel + 1}
        aria-expanded={row.node.isDir ? row.node.expanded : undefined}
        aria-current={index === current ? "location" : undefined}
        data-index={index}
        tabindex={index === tabbable ? 0 : -1}
        style:padding-left="{0.25 + (item.level - minLevel) * 0.875}rem"
        onclick={() => reveal(item)}
        onkeydown={() => {}}
      >
        <span
          class="twisty"
          class:open={row.node.isDir && row.node.expanded}
          aria-hidden="true"
          onclick={(event) => {
            if (!row.node.isDir) return;
            event.stopPropagation();
            toggle(item, index);
          }}
        >
          {#if row.node.isDir}<ChevronRight strokeWidth={2} />{/if}
        </span>
        <span class="text">{item.text}</span>
      </li>
    {/each}
  </ul>
{:else}
  <div class="empty">
    <ListTree class="empty-icon" strokeWidth={1.5} aria-hidden="true" />
    <p>{doc ? t("ui.outline.empty") : t("ui.outline.noDocument")}</p>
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
  .outline {
    flex: 1;
    min-height: 0;
    overflow: auto;
    margin: 0;
    padding: 0 var(--space-1) var(--space-3);
    list-style: none;
  }
  .item {
    position: relative;
    display: flex;
    align-items: center;
    gap: 0.25rem;
    min-height: 1.625rem;
    padding-top: 0.125rem;
    padding-bottom: 0.125rem;
    padding-right: var(--space-2);
    border-radius: var(--radius-sm);
    color: var(--color-text-muted);
    font-size: var(--font-size-md);
    line-height: 1.35;
    cursor: default;
    user-select: none;
    white-space: nowrap;
  }
  .item:hover {
    background: var(--color-bg-hover);
    color: var(--color-text);
  }
  .item.level-1 {
    color: var(--color-text);
    font-weight: 600;
  }
  .item.level-2 {
    color: var(--color-text);
  }
  .item.current {
    background: var(--color-accent-subtle);
    color: var(--color-text);
  }
  .item.current::before {
    content: "";
    position: absolute;
    left: 0;
    top: 0.3125rem;
    bottom: 0.3125rem;
    width: 2px;
    border-radius: 2px;
    background: var(--color-accent);
  }
  .item:focus-visible {
    outline-offset: -2px;
  }
  .text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .twisty {
    display: grid;
    place-items: center;
    align-self: stretch;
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
