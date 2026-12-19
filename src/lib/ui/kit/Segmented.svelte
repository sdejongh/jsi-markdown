<script lang="ts" generics="T extends string">
  import type { IconComponent } from "../icons";
  import { tooltip } from "../tooltip.svelte";

  /** Segmented control (radio group): arrow keys move the selection. */
  interface Segment {
    value: T;
    label: string;
    icon?: IconComponent;
    /** Formatted shortcut shown in the tooltip. */
    shortcut?: string | null;
  }
  interface Props {
    value: T;
    segments: Segment[];
    label: string;
    /** Show only icons (labels go to tooltips). */
    iconOnly?: boolean;
    size?: "sm" | "md";
    onchange: (value: T) => void;
  }
  let { value, segments, label, iconOnly = false, size = "md", onchange }: Props = $props();

  let buttons: HTMLButtonElement[] = $state([]);

  function onkeydown(event: KeyboardEvent, index: number) {
    let next = -1;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (index + 1) % segments.length;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (index - 1 + segments.length) % segments.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = segments.length - 1;
    if (next < 0) return;
    event.preventDefault();
    onchange(segments[next].value);
    buttons[next]?.focus();
  }
</script>

<div class="segmented {size}" class:icon-only={iconOnly} role="radiogroup" aria-label={label}>
  {#each segments as segment, index (segment.value)}
    {@const selected = segment.value === value}
    {@const Icon = segment.icon}
    <button
      bind:this={buttons[index]}
      type="button"
      role="radio"
      aria-checked={selected}
      aria-label={iconOnly ? segment.label : undefined}
      tabindex={selected ? 0 : -1}
      class:selected
      use:tooltip={iconOnly || segment.shortcut ? { label: segment.label, shortcut: segment.shortcut } : null}
      onclick={() => onchange(segment.value)}
      onkeydown={(event) => onkeydown(event, index)}
    >
      {#if Icon}<Icon strokeWidth={1.75} aria-hidden="true" />{/if}
      {#if !iconOnly}<span>{segment.label}</span>{/if}
    </button>
  {/each}
</div>

<style>
  .segmented {
    display: inline-flex;
    gap: 2px;
    padding: 2px;
    border-radius: var(--radius-md);
    background: var(--color-bg-muted);
  }
  button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.375rem;
    height: calc(var(--size-control) - 4px);
    padding: 0 var(--space-2);
    border: 0;
    border-radius: calc(var(--radius-md) - 1px);
    background: transparent;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    font-weight: 500;
    white-space: nowrap;
    transition:
      background-color var(--duration-fast) var(--ease-out),
      color var(--duration-fast) var(--ease-out),
      box-shadow var(--duration-fast) var(--ease-out);
  }
  .sm button {
    height: calc(var(--size-control-sm) - 2px);
  }
  .icon-only button {
    width: calc(var(--size-control) - 2px);
    padding: 0;
  }
  button :global(svg) {
    width: var(--size-icon-sm);
    height: var(--size-icon-sm);
  }
  button:hover:not(.selected) {
    color: var(--color-text);
  }
  button.selected {
    background: var(--color-bg-elevated);
    color: var(--color-text);
    box-shadow: var(--shadow-sm), 0 0 0 1px var(--color-border);
  }
  button:focus-visible {
    outline-offset: -1px;
  }
</style>
