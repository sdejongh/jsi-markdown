<script lang="ts">
  import type { HTMLInputAttributes } from "svelte/elements";
  import type { IconComponent } from "../icons";
  import type { Snippet } from "svelte";

  interface Props extends Omit<HTMLInputAttributes, "size"> {
    value?: string | number | null;
    icon?: IconComponent;
    invalid?: boolean;
    size?: "sm" | "md";
    element?: HTMLInputElement | null;
    /** Content placed at the end of the field (toggle buttons...). */
    trailing?: Snippet;
    mono?: boolean;
  }

  let {
    value = $bindable(),
    icon: Icon,
    invalid = false,
    size = "md",
    element = $bindable(null),
    trailing,
    mono = false,
    class: className = "",
    ...rest
  }: Props = $props();
</script>

<span class="field {size} {className}" class:invalid class:mono>
  {#if Icon}<Icon class="lead" strokeWidth={1.75} aria-hidden="true" />{/if}
  <input bind:this={element} bind:value aria-invalid={invalid || undefined} spellcheck="false" {...rest} />
  {#if trailing}<span class="trailing">{@render trailing()}</span>{/if}
</span>

<style>
  .field {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    height: var(--size-control);
    padding: 0 var(--space-2) 0 var(--space-3);
    border: 1px solid var(--color-border-strong);
    border-radius: var(--radius-md);
    background: var(--color-bg-input);
    transition: border-color var(--duration-fast) var(--ease-out), box-shadow var(--duration-fast) var(--ease-out);
  }
  .field:hover {
    border-color: var(--color-text-faint);
  }
  .field:focus-within {
    border-color: var(--color-focus-ring);
    box-shadow: 0 0 0 1px var(--color-focus-ring);
  }
  .field.invalid {
    border-color: var(--color-danger);
    box-shadow: 0 0 0 1px var(--color-danger);
  }
  .sm {
    height: var(--size-control-sm);
    padding-left: var(--space-2);
  }
  .field :global(.lead) {
    width: var(--size-icon-sm);
    height: var(--size-icon-sm);
    flex: none;
    color: var(--color-text-faint);
  }
  input {
    flex: 1;
    min-width: 0;
    height: 100%;
    padding: 0;
    border: 0;
    background: transparent;
    font-size: var(--font-size-md);
  }
  .sm input {
    font-size: var(--font-size-sm);
  }
  .mono input {
    font-family: var(--font-mono);
    font-size: var(--font-size-sm);
  }
  input:focus-visible {
    outline: none;
  }
  input::placeholder {
    color: var(--color-text-faint);
  }
  .trailing {
    display: flex;
    align-items: center;
    gap: 2px;
    flex: none;
  }
</style>
