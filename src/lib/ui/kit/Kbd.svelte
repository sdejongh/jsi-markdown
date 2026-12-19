<script lang="ts">
  /** A formatted key sequence ("Ctrl+K Ctrl+S" or "⌘K ⌘S"), one keycap per chord. */
  interface Props {
    keys: string | null | undefined;
    size?: "sm" | "md";
  }
  let { keys, size = "sm" }: Props = $props();
  const chords = $derived(keys ? keys.split(/\s+/).filter(Boolean) : []);
</script>

{#if chords.length}
  <span class="kbd-seq {size}">
    {#each chords as chord, index (index)}
      <kbd>{chord}</kbd>
    {/each}
  </span>
{/if}

<style>
  .kbd-seq {
    display: inline-flex;
    gap: 0.1875rem;
    flex: none;
  }
  kbd {
    display: inline-block;
    min-width: 1.25rem;
    padding: 0 0.3125rem;
    border: 1px solid var(--color-border);
    border-bottom-width: 2px;
    border-radius: var(--radius-sm);
    background: var(--color-bg-subtle);
    color: var(--color-text-muted);
    font-family: var(--font-ui);
    font-size: var(--font-size-xs);
    line-height: 1.125rem;
    text-align: center;
    white-space: nowrap;
  }
  .md kbd {
    font-size: var(--font-size-sm);
    line-height: 1.375rem;
    padding: 0 0.4375rem;
  }
</style>
