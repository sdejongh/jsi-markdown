<script lang="ts" generics="T extends string | number">
  /** Native select (accessible, keyboard friendly) with the shell styling. */
  interface Option {
    value: T;
    label: string;
  }
  interface Props {
    value: T;
    options: Option[];
    id?: string;
    label?: string;
    disabled?: boolean;
    size?: "sm" | "md";
    onchange?: (value: T) => void;
  }
  let { value = $bindable(), options, id, label, disabled = false, size = "md", onchange }: Props = $props();

  function handle(event: Event) {
    const index = (event.currentTarget as HTMLSelectElement).selectedIndex;
    const option = options[index];
    if (!option) return;
    value = option.value;
    onchange?.(option.value);
  }
</script>

<span class="select {size}">
  <select {id} aria-label={label} {disabled} onchange={handle}>
    {#each options as option (option.value)}
      <option value={String(option.value)} selected={option.value === value}>{option.label}</option>
    {/each}
  </select>
  <svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
</span>

<style>
  .select {
    position: relative;
    display: inline-flex;
    min-width: 9rem;
  }
  select {
    appearance: none;
    width: 100%;
    height: var(--size-control);
    padding: 0 1.75rem 0 var(--space-3);
    border: 1px solid var(--color-border-strong);
    border-radius: var(--radius-md);
    background: var(--color-bg-input);
    font-size: var(--font-size-md);
    transition: border-color var(--duration-fast) var(--ease-out);
  }
  select:hover:not(:disabled) {
    border-color: var(--color-text-faint);
  }
  select:focus-visible {
    outline: 2px solid var(--color-focus-ring);
    outline-offset: 0;
    border-color: transparent;
  }
  .sm select {
    height: var(--size-control-sm);
    font-size: var(--font-size-sm);
  }
  .chevron {
    position: absolute;
    right: 0.5rem;
    top: 50%;
    width: 0.875rem;
    height: 0.875rem;
    transform: translateY(-50%);
    fill: none;
    stroke: var(--color-text-muted);
    stroke-width: 2;
    pointer-events: none;
  }
</style>
