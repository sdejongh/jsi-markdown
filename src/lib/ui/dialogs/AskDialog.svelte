<script lang="ts">
  import { untrack } from "svelte";
  import type { AskOptions } from "../../core/dialogs";
  import Button from "../kit/Button.svelte";
  import Modal from "../kit/Modal.svelte";

  let { options, onresolve }: { options: AskOptions; onresolve: (value: string | null) => void } = $props();

  const uid = `ask-${Math.random().toString(36).slice(2, 8)}`;
  const primaryId = $derived(
    (options.buttons.find((b) => b.kind === "primary") ?? options.buttons.find((b) => b.id !== options.cancelId) ?? options.buttons[0])?.id,
  );
  // Conventional order: the default/cancel action on the left, the primary action last.
  const ordered = $derived([...options.buttons].reverse());
  let checked = $state(untrack(() => options.checkbox?.checked ?? false));
</script>

<Modal
  size="sm"
  layer="dialog"
  role="alertdialog"
  labelledby="{uid}-title"
  describedby="{uid}-message"
  onclose={() => onresolve(options.cancelId ?? null)}
>
  <div class="body">
    <h2 id="{uid}-title">{options.title}</h2>
    <p id="{uid}-message">{options.message}</p>
    {#if options.detail}<p class="detail">{options.detail}</p>{/if}
    {#if options.checkbox}
      <label class="check">
        <input type="checkbox" bind:checked onchange={() => options.checkbox?.onchange(checked)} />
        <span>{options.checkbox.label}</span>
      </label>
    {/if}
  </div>
  <div class="footer">
    {#each ordered as button (button.id)}
      <Button
        variant={button.kind === "primary" ? "primary" : button.kind === "danger" ? "danger" : "secondary"}
        data-autofocus={button.id === primaryId ? "" : undefined}
        onclick={() => onresolve(button.id)}
      >
        {button.label}
      </Button>
    {/each}
  </div>
</Modal>

<style>
  .body {
    padding: var(--space-6) var(--space-6) var(--space-4);
  }
  h2 {
    margin: 0 0 var(--space-2);
    font-size: var(--font-size-xl);
    font-weight: 600;
    line-height: 1.3;
  }
  p {
    margin: 0;
    color: var(--color-text);
    font-size: var(--font-size-lg);
    line-height: 1.5;
    overflow-wrap: anywhere;
  }
  .detail {
    margin-top: var(--space-2);
    color: var(--color-text-muted);
    font-size: var(--font-size-md);
  }
  .check {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin-top: var(--space-4);
    color: var(--color-text);
    font-size: var(--font-size-md);
    cursor: pointer;
  }
  .check input {
    width: 1rem;
    height: 1rem;
    margin: 0;
    accent-color: var(--color-accent);
  }
  .footer {
    display: flex;
    justify-content: flex-end;
    flex-wrap: wrap;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-6) var(--space-6);
  }
</style>
