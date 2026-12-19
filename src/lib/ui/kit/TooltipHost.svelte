<script lang="ts">
  import { tick } from "svelte";
  import { tooltipStore } from "../tooltip.svelte";

  const current = $derived(tooltipStore.current);
  let element: HTMLDivElement | undefined = $state();
  let style = $state("");

  $effect(() => {
    const tip = current;
    if (!tip) return;
    style = "visibility:hidden";
    void tick().then(() => {
      if (!element || tooltipStore.current !== tip) return;
      const { rect } = tip;
      const width = element.offsetWidth;
      const height = element.offsetHeight;
      const gap = 6;
      const placement = tip.content.placement ?? "bottom";
      let left: number;
      let top: number;
      if (placement === "right") {
        left = rect.right + gap;
        top = rect.top + rect.height / 2 - height / 2;
      } else {
        left = rect.left + rect.width / 2 - width / 2;
        top = placement === "top" ? rect.top - height - gap : rect.bottom + gap;
        if (top + height > innerHeight - 4) top = rect.top - height - gap;
        if (top < 4) top = rect.bottom + gap;
      }
      left = Math.max(4, Math.min(left, innerWidth - width - 4));
      style = `left:${left}px;top:${top}px`;
    });
  });
</script>

<svelte:window onscroll={() => tooltipStore.hide()} onkeydown={() => tooltipStore.hide()} />

{#if current}
  <div bind:this={element} class="tooltip" role="tooltip" {style}>
    <span>{current.content.label}</span>
    {#if current.content.shortcut}<span class="shortcut">{current.content.shortcut}</span>{/if}
  </div>
{/if}

<style>
  .tooltip {
    position: fixed;
    z-index: var(--z-tooltip);
    display: flex;
    align-items: center;
    gap: var(--space-2);
    max-width: 20rem;
    padding: 0.25rem 0.5rem;
    border-radius: var(--radius-sm);
    background: var(--color-tooltip-bg);
    color: var(--color-tooltip-fg);
    font-size: var(--font-size-sm);
    line-height: 1.3;
    pointer-events: none;
    animation: appear var(--duration-fast) var(--ease-out);
  }
  .shortcut {
    opacity: 0.65;
    white-space: nowrap;
  }
  @keyframes appear {
    from {
      opacity: 0;
    }
  }
</style>
