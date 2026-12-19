<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLButtonAttributes } from "svelte/elements";
  import type { IconComponent } from "../icons";
  import { tooltip as tooltipAction, type TooltipParam } from "../tooltip.svelte";

  interface Props extends HTMLButtonAttributes {
    variant?: "primary" | "secondary" | "ghost" | "danger";
    size?: "sm" | "md";
    icon?: IconComponent;
    /** Show a spinner and block clicks. */
    busy?: boolean;
    element?: HTMLButtonElement | null;
    tooltip?: TooltipParam;
    children?: Snippet;
  }

  let {
    variant = "secondary",
    size = "md",
    icon: Icon,
    busy = false,
    element = $bindable(null),
    tooltip = null,
    type = "button",
    disabled,
    children,
    class: className = "",
    ...rest
  }: Props = $props();
</script>

<button
  bind:this={element}
  {type}
  class="btn {variant} {size} {className}"
  disabled={disabled || busy}
  aria-busy={busy || undefined}
  use:tooltipAction={tooltip}
  {...rest}
>
  {#if busy}
    <span class="spinner" aria-hidden="true"></span>
  {:else if Icon}
    <Icon size="1em" strokeWidth={1.75} aria-hidden="true" />
  {/if}
  {#if children}<span class="label">{@render children()}</span>{/if}
</button>

<style>
  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    height: var(--size-control);
    padding: 0 var(--space-3);
    border: 1px solid transparent;
    border-radius: var(--radius-md);
    font-size: var(--font-size-md);
    font-weight: 500;
    white-space: nowrap;
    user-select: none;
    transition:
      background-color var(--duration-fast) var(--ease-out),
      border-color var(--duration-fast) var(--ease-out),
      color var(--duration-fast) var(--ease-out);
  }
  .btn :global(svg) {
    width: var(--size-icon);
    height: var(--size-icon);
    flex: none;
  }
  .sm {
    height: var(--size-control-sm);
    padding: 0 var(--space-2);
    font-size: var(--font-size-sm);
    gap: var(--space-1);
  }
  .sm :global(svg) {
    width: var(--size-icon-sm);
    height: var(--size-icon-sm);
  }
  .primary {
    background: var(--color-accent);
    color: var(--color-accent-contrast);
  }
  .primary:hover:not(:disabled) {
    background: var(--color-accent-hover);
  }
  .secondary {
    background: var(--color-bg-elevated);
    border-color: var(--color-border-strong);
    color: var(--color-text);
  }
  .secondary:hover:not(:disabled) {
    background: var(--color-bg-hover);
  }
  .ghost {
    background: transparent;
    color: var(--color-text);
  }
  .ghost:hover:not(:disabled) {
    background: var(--color-bg-hover);
  }
  .danger {
    background: var(--color-danger);
    color: #fff;
  }
  :global(html[data-theme="dark"]) .danger {
    color: #16181d;
  }
  .danger:hover:not(:disabled) {
    filter: brightness(1.06);
  }
  .btn:active:not(:disabled) {
    transform: translateY(0.5px);
  }
  .btn:disabled {
    opacity: 0.5;
  }
  .label {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .spinner {
    width: 0.875rem;
    height: 0.875rem;
    border-radius: 50%;
    border: 2px solid currentColor;
    border-right-color: transparent;
    animation: spin 0.7s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
