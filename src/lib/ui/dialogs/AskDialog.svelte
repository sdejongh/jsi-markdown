<script lang="ts">
  import { untrack } from "svelte";
  import type { AskOptions } from "../../core/dialogs";
  import type { TextDiff } from "../../core/text-diff";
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

  // Optional diff, loaded the first time it is shown. The dialog stays open.
  let showChanges = $state(false);
  let diff = $state<TextDiff | null>(null);
  let diffError = $state<string | null>(null);

  async function toggleChanges() {
    showChanges = !showChanges;
    if (!showChanges || diff || !options.changes) return;
    diffError = null;
    try {
      diff = await options.changes.load();
    } catch (error) {
      diffError = error instanceof Error ? error.message : String(error);
    }
  }
</script>

<Modal
  size={showChanges ? "lg" : "sm"}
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
    {#if options.changes}
      <div class="toggle">
        <Button variant="secondary" size="sm" aria-expanded={showChanges} aria-controls="{uid}-changes" onclick={toggleChanges}>
          {showChanges ? options.changes.hideLabel : options.changes.showLabel}
        </Button>
      </div>
    {/if}
    {#if options.changes && showChanges}
      <!-- Document text is untrusted: it is only ever rendered as text. -->
      <!-- A scrollable region must be reachable with the keyboard. -->
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <div class="changes" id="{uid}-changes" role="region" aria-label={options.changes.hideLabel} tabindex="0">
        {#if diffError}
          <p class="note">{diffError}</p>
        {:else if !diff}
          <p class="note">…</p>
        {:else if diff.hunks.length === 0}
          <p class="note">{options.changes.emptyLabel}</p>
        {:else}
          <p class="summary"><span class="plus">+{diff.added}</span> <span class="minus">−{diff.removed}</span></p>
          {#each diff.hunks as hunk, index (index)}
            {#if index > 0}<div class="gap" aria-hidden="true">⋯</div>{/if}
            {#each hunk as line, row (row)}
              <div class="line {line.kind}">
                <span class="num">{line.oldLine ?? ""}</span>
                <span class="num">{line.newLine ?? ""}</span>
                <span class="sign">{line.kind === "add" ? "+" : line.kind === "del" ? "−" : ""}</span>
                <span class="text">{line.text}</span>
              </div>
            {/each}
          {/each}
          {#if diff.truncated}<p class="note">{options.changes.truncatedLabel}</p>{/if}
        {/if}
      </div>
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
    min-height: 0;
    overflow-y: auto;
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
  .changes {
    margin-top: var(--space-2);
    max-height: min(50vh, 28rem);
    overflow: auto;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-bg-subtle);
    font-family: var(--font-mono);
    font-size: var(--font-size-sm);
    line-height: 1.55;
  }
  .changes:focus-visible {
    outline: 2px solid var(--color-accent);
    outline-offset: 1px;
  }
  .changes .note,
  .changes .summary {
    padding: var(--space-2) var(--space-3);
    color: var(--color-text-muted);
    font-family: var(--font-ui);
    font-size: var(--font-size-md);
  }
  .changes .summary {
    border-bottom: 1px solid var(--color-border);
    font-family: var(--font-mono);
    font-size: var(--font-size-sm);
  }
  .plus {
    color: var(--color-success);
  }
  .minus {
    color: var(--color-danger);
  }
  .line {
    display: grid;
    grid-template-columns: 3.25em 3.25em 1.5em minmax(0, 1fr);
    min-height: 1.55em;
  }
  .line.add {
    background: var(--color-success-subtle);
  }
  .line.del {
    background: var(--color-danger-subtle);
  }
  .num {
    padding-right: 0.6em;
    color: var(--color-text-faint);
    text-align: right;
    user-select: none;
  }
  .sign {
    text-align: center;
    user-select: none;
  }
  .line.add .sign {
    color: var(--color-success);
  }
  .line.del .sign {
    color: var(--color-danger);
  }
  .text {
    padding-right: var(--space-3);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    color: var(--color-text);
  }
  .gap {
    padding: 0 var(--space-3);
    border-block: 1px solid var(--color-border);
    color: var(--color-text-faint);
    text-align: center;
    user-select: none;
  }
  .toggle {
    margin-top: var(--space-4);
  }
  .footer {
    flex: none;
    display: flex;
    justify-content: flex-end;
    flex-wrap: wrap;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-6) var(--space-6);
  }
</style>
