<script lang="ts">
  import { settings } from "../../core/settings.svelte";
  import { t } from "../../i18n/index.svelte";
  import { Folder, ListTree, Search } from "../icons";
  import { shortcutFor } from "../shortcuts";
  import { tooltip } from "../tooltip.svelte";
  import FilesPanel from "./FilesPanel.svelte";
  import OutlinePanel from "./OutlinePanel.svelte";
  import SearchPanel from "./SearchPanel.svelte";

  let { maxWidth = 600 }: { maxWidth?: number } = $props();

  const MIN_WIDTH = 180;
  const layout = $derived(settings.value.layout);

  let dragWidth = $state<number | null>(null);
  const width = $derived(Math.round(Math.min(maxWidth, Math.max(MIN_WIDTH, dragWidth ?? layout.sidebarWidth))));
  let startX = 0;
  let startWidth = 0;

  const panels = $derived([
    { id: "files" as const, label: t("ui.sidebar.files"), icon: Folder, command: "view.showFiles" },
    { id: "outline" as const, label: t("ui.sidebar.outline"), icon: ListTree, command: "view.showOutline" },
    { id: "search" as const, label: t("ui.sidebar.search"), icon: Search, command: "view.showSearch" },
  ]);

  let tabButtons: HTMLButtonElement[] = $state([]);

  function selectPanel(index: number, focus = false) {
    layout.sidebarPanel = panels[index].id;
    if (focus) tabButtons[index]?.focus();
  }

  function onTabKeydown(event: KeyboardEvent, index: number) {
    const count = panels.length;
    if (event.key === "ArrowRight") selectPanel((index + 1) % count, true);
    else if (event.key === "ArrowLeft") selectPanel((index - 1 + count) % count, true);
    else return;
    event.preventDefault();
  }

  function onpointerdown(event: PointerEvent) {
    if (event.button !== 0) return;
    event.preventDefault();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    startX = event.clientX;
    startWidth = width;
    dragWidth = width;
  }

  function onpointermove(event: PointerEvent) {
    if (dragWidth === null) return;
    dragWidth = startWidth + event.clientX - startX;
  }

  function onpointerup() {
    if (dragWidth === null) return;
    layout.sidebarWidth = width;
    dragWidth = null;
  }

  function onResizeKeydown(event: KeyboardEvent) {
    const step = event.shiftKey ? 48 : 16;
    if (event.key === "ArrowLeft") layout.sidebarWidth = Math.max(MIN_WIDTH, width - step);
    else if (event.key === "ArrowRight") layout.sidebarWidth = Math.min(maxWidth, width + step);
    else return;
    event.preventDefault();
  }
</script>

<aside class="sidebar" class:resizing={dragWidth !== null} style:width="{width}px" aria-label={t("ui.sidebar.label")}>
  <div class="tabs" role="tablist" aria-label={t("ui.sidebar.panels")}>
    {#each panels as panel, index (panel.id)}
      {@const Icon = panel.icon}
      {@const selected = layout.sidebarPanel === panel.id}
      <button
        bind:this={tabButtons[index]}
        type="button"
        role="tab"
        id="sidebar-tab-{panel.id}"
        aria-selected={selected}
        aria-controls="sidebar-panel"
        tabindex={selected ? 0 : -1}
        class:selected
        use:tooltip={{ label: panel.label, shortcut: shortcutFor(panel.command) }}
        onclick={() => selectPanel(index)}
        onkeydown={(event) => onTabKeydown(event, index)}
      >
        <Icon strokeWidth={1.75} aria-hidden="true" />
        {#if selected}<span>{panel.label}</span>{/if}
      </button>
    {/each}
  </div>
  <div class="panel" id="sidebar-panel" role="tabpanel" aria-labelledby="sidebar-tab-{layout.sidebarPanel}">
    {#if layout.sidebarPanel === "files"}
      <FilesPanel />
    {:else if layout.sidebarPanel === "outline"}
      <OutlinePanel />
    {:else}
      <SearchPanel />
    {/if}
  </div>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <div
    class="resizer"
    role="separator"
    aria-orientation="vertical"
    aria-label={t("ui.sidebar.resize")}
    aria-valuenow={width}
    aria-valuemin={MIN_WIDTH}
    aria-valuemax={Math.round(maxWidth)}
    tabindex="0"
    {onpointerdown}
    {onpointermove}
    {onpointerup}
    onpointercancel={onpointerup}
    ondblclick={() => (layout.sidebarWidth = 260)}
    onkeydown={onResizeKeydown}
  ></div>
</aside>

<style>
  .sidebar {
    position: relative;
    display: flex;
    flex-direction: column;
    flex: none;
    min-width: 0;
    border-right: 1px solid var(--color-separator);
    background: var(--color-bg-subtle);
  }
  .tabs {
    display: flex;
    gap: 2px;
    padding: var(--space-2) var(--space-2) var(--space-1);
    flex: none;
  }
  .tabs button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.375rem;
    flex: none;
    min-width: var(--size-control-sm);
    height: var(--size-control-sm);
    padding: 0 var(--space-2);
    border: 0;
    border-radius: var(--radius-md);
    background: transparent;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    font-weight: 500;
    transition:
      background-color var(--duration-fast) var(--ease-out),
      color var(--duration-fast) var(--ease-out);
  }
  .tabs button span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .tabs button :global(svg) {
    width: var(--size-icon-sm);
    height: var(--size-icon-sm);
    flex: none;
  }
  .tabs button:hover {
    color: var(--color-text);
    background: var(--color-bg-hover);
  }
  .tabs button.selected {
    flex: 0 1 auto;
    min-width: 0;
    background: var(--color-bg-active);
    color: var(--color-text);
  }
  .panel {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
  }
  .resizer {
    position: absolute;
    top: 0;
    right: -3px;
    bottom: 0;
    width: 6px;
    cursor: col-resize;
    touch-action: none;
    z-index: 2;
  }
  .resizer::after {
    content: "";
    position: absolute;
    top: 0;
    bottom: 0;
    left: 2px;
    width: 2px;
    background: var(--color-accent);
    opacity: 0;
    transition: opacity var(--duration-fast) var(--ease-out);
  }
  .resizer:hover::after,
  .resizer:focus-visible::after,
  .resizing .resizer::after {
    opacity: 1;
    transition-delay: 80ms;
  }
  .resizer:focus-visible {
    outline: none;
  }
  .resizing {
    user-select: none;
  }
</style>
