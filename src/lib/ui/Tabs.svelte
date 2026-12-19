<script lang="ts">
  import { onDestroy, tick } from "svelte";
  import { documents, type Doc } from "../core/documents.svelte";
  import { t } from "../i18n/index.svelte";
  import { Plus, X } from "./icons";
  import IconButton from "./kit/IconButton.svelte";
  import { menuStore } from "./menu.svelte";
  import { tabContextMenu } from "./menus";
  import { runCommand } from "./shortcuts";
  import { tooltip } from "./tooltip.svelte";

  let strip: HTMLDivElement;
  let overflowing = $state({ left: false, right: false });

  /** Drag state: pointer-based reordering (HTML5 DnD conflicts with native file drop). */
  let drag: { id: string; startX: number; pointerId: number; active: boolean } | null = null;
  let draggingId = $state<string | null>(null);

  function updateOverflow() {
    if (!strip) return;
    overflowing = {
      left: strip.scrollLeft > 1,
      right: strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1,
    };
  }

  // Keep the active tab in view.
  $effect(() => {
    const id = documents.activeId;
    void documents.list.length;
    void tick().then(() => {
      strip?.querySelector<HTMLElement>(`[data-doc="${id}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
      updateOverflow();
    });
  });

  function onwheel(event: WheelEvent) {
    if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
      strip.scrollLeft += event.deltaY;
      event.preventDefault();
    }
  }

  function onpointerdown(event: PointerEvent, doc: Doc) {
    if (event.button !== 0 || (event.target as HTMLElement).closest(".close")) return;
    documents.setActive(doc.id);
    endDrag();
    drag = { id: doc.id, startX: event.clientX, pointerId: event.pointerId, active: false };
    // Window listeners: reordering re-inserts the tab element, which would lose pointer capture.
    window.addEventListener("pointermove", onpointermove);
    window.addEventListener("pointerup", endDrag);
    window.addEventListener("pointercancel", endDrag);
    window.addEventListener("blur", endDrag);
  }

  function onpointermove(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (event.buttons === 0) {
      endDrag();
      return;
    }
    if (!drag.active) {
      if (Math.abs(event.clientX - drag.startX) < 5) return;
      drag.active = true;
      draggingId = drag.id;
    }
    // Move the tab when the pointer crosses the middle of a neighbour.
    const tabs = [...strip.querySelectorAll<HTMLElement>("[data-doc]")];
    const from = documents.list.findIndex((d) => d.id === drag!.id);
    let to = from;
    tabs.forEach((tab, index) => {
      const rect = tab.getBoundingClientRect();
      const middle = rect.left + rect.width / 2;
      if (index < from && event.clientX < middle) to = Math.min(to, index);
      if (index > from && event.clientX > middle) to = Math.max(to, index);
    });
    if (to !== from) documents.move(drag.id, to);
    // Auto-scroll near the edges.
    const bounds = strip.getBoundingClientRect();
    if (event.clientX < bounds.left + 24) strip.scrollLeft -= 12;
    else if (event.clientX > bounds.right - 24) strip.scrollLeft += 12;
  }

  function endDrag() {
    window.removeEventListener("pointermove", onpointermove);
    window.removeEventListener("pointerup", endDrag);
    window.removeEventListener("pointercancel", endDrag);
    window.removeEventListener("blur", endDrag);
    drag = null;
    draggingId = null;
  }

  onDestroy(endDrag);

  function onkeydown(event: KeyboardEvent, index: number) {
    let next = -1;
    if (event.key === "ArrowRight") next = (index + 1) % documents.list.length;
    else if (event.key === "ArrowLeft") next = (index - 1 + documents.list.length) % documents.list.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = documents.list.length - 1;
    else if (event.key === "Delete") {
      event.preventDefault();
      void documents.close(documents.list[index].id);
      return;
    } else if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
      event.preventDefault();
      const target = event.currentTarget as HTMLElement;
      const rect = target.getBoundingClientRect();
      menuStore.open({ items: tabContextMenu(documents.list[index]), x: rect.left, y: rect.bottom, returnFocus: target });
      return;
    }
    if (next < 0) return;
    event.preventDefault();
    const doc = documents.list[next];
    documents.setActive(doc.id);
    void tick().then(() => strip.querySelector<HTMLElement>(`[data-doc="${doc.id}"]`)?.focus());
  }

  function tabTitle(doc: Doc): string {
    return doc.path ?? doc.name;
  }
</script>

<div class="tabs" class:fade-left={overflowing.left} class:fade-right={overflowing.right}>
  <div
    bind:this={strip}
    class="strip"
    role="tablist"
    aria-label={t("ui.tabs.label")}
    tabindex="-1"
    {onwheel}
    onscroll={updateOverflow}
  >
    {#each documents.list as doc, index (doc.id)}
      {@const active = doc.id === documents.activeId}
      <div
        class="tab"
        class:active
        class:dirty={doc.dirty}
        class:dragging={draggingId === doc.id}
        role="tab"
        aria-selected={active}
        tabindex={active ? 0 : -1}
        data-doc={doc.id}
        use:tooltip={{ label: tabTitle(doc) }}
        onpointerdown={(event) => onpointerdown(event, doc)}
        onauxclick={(event) => {
          if (event.button === 1) {
            event.preventDefault();
            void documents.close(doc.id);
          }
        }}
        onmousedown={(event) => {
          if (event.button === 1) event.preventDefault(); // no autoscroll cursor
        }}
        oncontextmenu={(event) => menuStore.openAt(event, tabContextMenu(doc), doc.name)}
        onkeydown={(event) => onkeydown(event, index)}
      >
        <span class="name">{doc.name}</span>
        {#if doc.externallyModified}<span class="flag" aria-label={t("ui.tab.changedOnDisk")}>!</span>{/if}
        <button
          class="close"
          type="button"
          tabindex="-1"
          aria-label={doc.dirty ? t("ui.tab.closeUnsaved", { name: doc.name }) : t("ui.tab.closeNamed", { name: doc.name })}
          onclick={(event) => {
            event.stopPropagation();
            void documents.close(doc.id);
          }}
        >
          <span class="dot" aria-hidden="true"></span>
          <X strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
    {/each}
  </div>
  <IconButton icon={Plus} size="sm" label={t("ui.tabs.new")} command="file.new" onclick={() => runCommand("file.new")} />
</div>

<style>
  .tabs {
    position: relative;
    display: flex;
    align-items: center;
    gap: var(--space-1);
    height: 100%;
    min-width: 0;
  }
  .strip {
    display: flex;
    align-items: center;
    gap: 2px;
    height: 100%;
    min-width: 0;
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
  }
  .strip::-webkit-scrollbar {
    display: none;
  }
  .fade-left .strip {
    mask-image: linear-gradient(to right, transparent, #000 1.5rem);
  }
  .fade-right .strip {
    mask-image: linear-gradient(to left, transparent, #000 1.5rem);
  }
  .fade-left.fade-right .strip {
    mask-image: linear-gradient(to right, transparent, #000 1.5rem, #000 calc(100% - 1.5rem), transparent);
  }
  .tab {
    position: relative;
    display: flex;
    align-items: center;
    gap: var(--space-1);
    flex: none;
    max-width: 14rem;
    height: 1.875rem;
    padding: 0 0.25rem 0 0.625rem;
    border-radius: var(--radius-md);
    color: var(--color-text-muted);
    font-size: var(--font-size-md);
    user-select: none;
    touch-action: pan-x;
    transition:
      background-color var(--duration-fast) var(--ease-out),
      color var(--duration-fast) var(--ease-out);
  }
  .tab:hover {
    background: var(--color-bg-hover);
    color: var(--color-text);
  }
  .tab.active {
    background: var(--color-bg);
    color: var(--color-text);
    box-shadow: 0 0 0 1px var(--color-border), var(--shadow-sm);
  }
  .tab.dragging {
    opacity: 0.85;
    box-shadow: 0 0 0 1px var(--color-border-strong), var(--shadow-md);
    z-index: 1;
  }
  .tab:focus-visible {
    outline-offset: -2px;
  }
  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .flag {
    color: var(--color-warning);
    font-weight: 700;
  }
  .close {
    position: relative;
    display: grid;
    place-items: center;
    flex: none;
    width: 1.25rem;
    height: 1.25rem;
    padding: 0;
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--color-text-faint);
  }
  .close :global(svg) {
    width: 0.8125rem;
    height: 0.8125rem;
    opacity: 0;
  }
  .tab:hover .close :global(svg),
  .tab.active .close :global(svg) {
    opacity: 1;
  }
  .close:hover {
    background: var(--color-bg-active);
    color: var(--color-text);
  }
  .dot {
    position: absolute;
    width: 0.5rem;
    height: 0.5rem;
    border-radius: 50%;
    background: var(--color-text-muted);
    display: none;
  }
  /* Unsaved: a dot that turns into the close cross on hover. */
  .tab.dirty:not(:hover) .dot {
    display: block;
  }
  .tab.dirty:not(:hover) .close :global(svg) {
    opacity: 0;
  }
</style>
