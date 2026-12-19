<script lang="ts">
  import type { HTMLButtonAttributes } from "svelte/elements";
  import type { IconComponent } from "../icons";
  import { shortcutFor } from "../shortcuts";
  import { tooltip } from "../tooltip.svelte";

  interface Props extends HTMLButtonAttributes {
    icon: IconComponent;
    /** Accessible name, also shown as the tooltip. */
    label: string;
    /** Command whose bound shortcut is shown in the tooltip. */
    command?: string;
    /** Toggle buttons: rendered pressed. */
    active?: boolean | null;
    size?: "sm" | "md";
    tooltipPlacement?: "bottom" | "top" | "right";
    /** Keep the editor focused when clicked (formatting buttons). */
    keepFocus?: boolean;
    element?: HTMLButtonElement | null;
  }

  let {
    icon: Icon,
    label,
    command,
    active = null,
    size = "md",
    tooltipPlacement = "bottom",
    keepFocus = false,
    element = $bindable(null),
    class: className = "",
    onmousedown,
    ...rest
  }: Props = $props();

  const shortcut = $derived(command ? shortcutFor(command) : null);
</script>

<button
  bind:this={element}
  type="button"
  class="icon-btn {size} {className}"
  class:active
  aria-label={label}
  aria-pressed={active === null ? undefined : active}
  use:tooltip={{ label, shortcut, placement: tooltipPlacement }}
  onmousedown={(event) => {
    if (keepFocus) event.preventDefault();
    onmousedown?.(event);
  }}
  {...rest}
>
  <Icon strokeWidth={1.75} aria-hidden="true" />
</button>

<style>
  .icon-btn {
    display: inline-grid;
    place-items: center;
    flex: none;
    width: var(--size-control);
    height: var(--size-control);
    padding: 0;
    border: 0;
    border-radius: var(--radius-md);
    background: transparent;
    color: var(--color-text-muted);
    transition:
      background-color var(--duration-fast) var(--ease-out),
      color var(--duration-fast) var(--ease-out);
  }
  .icon-btn :global(svg) {
    width: var(--size-icon);
    height: var(--size-icon);
  }
  .sm {
    width: var(--size-control-sm);
    height: var(--size-control-sm);
    border-radius: var(--radius-sm);
  }
  .sm :global(svg) {
    width: var(--size-icon-sm);
    height: var(--size-icon-sm);
  }
  .icon-btn:hover:not(:disabled) {
    background: var(--color-bg-hover);
    color: var(--color-text);
  }
  .icon-btn:active:not(:disabled),
  .icon-btn.active {
    background: var(--color-bg-active);
    color: var(--color-text);
  }
  .icon-btn:disabled {
    color: var(--color-text-disabled);
  }
</style>
