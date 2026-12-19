<script lang="ts">
  import type { Snippet } from "svelte";

  /** One setting: label and description on the left, control on the right. */
  interface Props {
    label: string;
    description?: string;
    /** id of the control, for the label's `for`. */
    for?: string;
    /** Stack the control below the label (wide controls). */
    stacked?: boolean;
    children: Snippet;
  }
  let { label, description, for: htmlFor, stacked = false, children }: Props = $props();
</script>

<div class="row" class:stacked>
  <div class="text">
    {#if htmlFor}
      <label for={htmlFor}>{label}</label>
    {:else}
      <span class="label">{label}</span>
    {/if}
    {#if description}<p>{description}</p>{/if}
  </div>
  <div class="control">
    {@render children()}
  </div>
</div>

<style>
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-6);
    padding: var(--space-3) 0;
    border-bottom: 1px solid var(--color-separator);
  }
  .row:last-child {
    border-bottom: 0;
  }
  .stacked {
    flex-direction: column;
    align-items: stretch;
    gap: var(--space-2);
  }
  .text {
    min-width: 0;
  }
  label,
  .label {
    display: block;
    font-weight: 500;
  }
  p {
    margin: 2px 0 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    line-height: 1.45;
  }
  .control {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    flex: none;
  }
  .stacked .control {
    flex: 1;
  }
</style>
