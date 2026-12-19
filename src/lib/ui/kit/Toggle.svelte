<script lang="ts">
  /** A switch. Use inside a label or pass `label` for the accessible name. */
  interface Props {
    checked: boolean;
    label?: string;
    disabled?: boolean;
    id?: string;
    onchange?: (checked: boolean) => void;
  }
  let { checked = $bindable(), label, disabled = false, id, onchange }: Props = $props();
</script>

<button
  {id}
  type="button"
  role="switch"
  class="switch"
  aria-checked={checked}
  aria-label={label}
  {disabled}
  onclick={() => {
    checked = !checked;
    onchange?.(checked);
  }}
>
  <span class="thumb"></span>
</button>

<style>
  .switch {
    position: relative;
    flex: none;
    width: 2rem;
    height: 1.125rem;
    padding: 0;
    border: 1px solid var(--color-border-strong);
    border-radius: 999px;
    background: var(--color-bg-muted);
    transition:
      background-color var(--duration-normal) var(--ease-out),
      border-color var(--duration-normal) var(--ease-out);
  }
  .thumb {
    position: absolute;
    top: 1px;
    left: 1px;
    width: 0.875rem;
    height: 0.875rem;
    border-radius: 50%;
    background: #fff;
    box-shadow: var(--shadow-sm);
    transition: transform var(--duration-normal) var(--ease-out);
  }
  [aria-checked="true"] {
    background: var(--color-accent);
    border-color: var(--color-accent);
  }
  [aria-checked="true"] .thumb {
    transform: translateX(0.875rem);
  }
  .switch:disabled {
    opacity: 0.5;
  }
</style>
