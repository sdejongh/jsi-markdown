<script lang="ts">
  import { documents } from "../../core/documents.svelte";
  import { editorBridge } from "../../core/editor-bridge";
  import type { OutlineItem } from "../../core/types";
  import { uiState } from "../../core/ui-state.svelte";
  import { t } from "../../i18n/index.svelte";
  import { extractOutline } from "../../markdown";
  import { ListTree } from "../icons";
  import { currentSection } from "../outline";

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
  const current = $derived(uiState.cursor ? currentSection(items, uiState.cursor.line) : -1);

  // Keep the current section visible.
  $effect(() => {
    if (current < 0 || !list) return;
    list.querySelector<HTMLElement>(`[data-index="${current}"]`)?.scrollIntoView({ block: "nearest" });
  });

  function reveal(item: OutlineItem) {
    const bridge = editorBridge();
    bridge?.revealLine(item.line + 1);
    bridge?.focus();
  }

  function onkeydown(event: KeyboardEvent) {
    const target = event.target as HTMLElement;
    const index = Number(target.dataset.index ?? -1);
    let next = -1;
    if (event.key === "ArrowDown") next = Math.min(items.length - 1, index + 1);
    else if (event.key === "ArrowUp") next = Math.max(0, index - 1);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = items.length - 1;
    if (next < 0) return;
    event.preventDefault();
    list?.querySelector<HTMLElement>(`[data-index="${next}"]`)?.focus();
  }
</script>

{#if items.length}
  <ul bind:this={list} class="outline" aria-label={t("ui.outline.label")}>
    {#each items as item, index (index)}
      <li>
        <button
          type="button"
          class="item level-{item.level}"
          class:current={index === current}
          aria-current={index === current ? "location" : undefined}
          data-index={index}
          tabindex={index === Math.max(0, current) ? 0 : -1}
          style:padding-left="{0.625 + (item.level - minLevel) * 0.875}rem"
          onclick={() => reveal(item)}
          {onkeydown}
        >
          {item.text}
        </button>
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
  .outline {
    flex: 1;
    min-height: 0;
    overflow: auto;
    margin: 0;
    padding: var(--space-1) var(--space-1) var(--space-3);
    list-style: none;
  }
  .item {
    position: relative;
    display: block;
    width: 100%;
    min-height: 1.625rem;
    padding: 0.25rem var(--space-2);
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--color-text-muted);
    font-size: var(--font-size-md);
    line-height: 1.35;
    text-align: left;
    overflow: hidden;
    text-overflow: ellipsis;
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
