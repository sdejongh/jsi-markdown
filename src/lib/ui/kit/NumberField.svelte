<script lang="ts">
  /** Numeric input that commits clamped values on change (not on every keystroke). */
  interface Props {
    value: number;
    min?: number;
    max?: number;
    step?: number;
    id?: string;
    label?: string;
    /** Unit shown after the field (px, mm...). */
    unit?: string;
    width?: string;
    onchange: (value: number) => void;
  }
  let { value, min = -Infinity, max = Infinity, step = 1, id, label, unit, width = "4.5rem", onchange }: Props = $props();

  function commit(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const parsed = Number(input.value);
    if (!Number.isFinite(parsed) || input.value.trim() === "") {
      input.value = String(value);
      return;
    }
    const decimals = String(step).split(".")[1]?.length ?? 0;
    const clamped = Number(Math.min(max, Math.max(min, parsed)).toFixed(decimals));
    input.value = String(clamped);
    if (clamped !== value) onchange(clamped);
  }
</script>

<span class="number">
  <input
    {id}
    type="number"
    aria-label={label}
    value={value}
    min={Number.isFinite(min) ? min : undefined}
    max={Number.isFinite(max) ? max : undefined}
    {step}
    style:width
    onchange={commit}
    onkeydown={(event) => {
      if (event.key === "Enter") commit(event);
    }}
  />
  {#if unit}<span class="unit">{unit}</span>{/if}
</span>

<style>
  .number {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
  }
  input {
    height: var(--size-control);
    padding: 0 var(--space-2);
    border: 1px solid var(--color-border-strong);
    border-radius: var(--radius-md);
    background: var(--color-bg-input);
    font-size: var(--font-size-md);
    font-variant-numeric: tabular-nums;
  }
  input:hover {
    border-color: var(--color-text-faint);
  }
  input:focus-visible {
    outline: 2px solid var(--color-focus-ring);
    outline-offset: 0;
    border-color: transparent;
  }
  .unit {
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }
</style>
