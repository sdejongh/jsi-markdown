<script lang="ts">
  import { untrack } from "svelte";
  import type { PromptOptions } from "../../core/dialogs";
  import { t } from "../../i18n/index.svelte";
  import Button from "../kit/Button.svelte";
  import Modal from "../kit/Modal.svelte";
  import TextField from "../kit/TextField.svelte";

  let { options, onresolve }: { options: PromptOptions; onresolve: (value: string | null) => void } = $props();

  const uid = `prompt-${Math.random().toString(36).slice(2, 8)}`;
  let value = $state(untrack(() => options.value ?? ""));
  let touched = $state(false);
  const error = $derived(options.validate ? options.validate(value) : null);

  function submit(event: SubmitEvent) {
    event.preventDefault();
    touched = true;
    if (error) return;
    onresolve(value);
  }

  /** Pre-select the file name without its extension (after the modal moved focus). */
  function selectStem(wrapper: HTMLElement) {
    setTimeout(() => {
      const input = wrapper.querySelector("input");
      if (!input) return;
      const dot = input.value.lastIndexOf(".");
      input.setSelectionRange(0, dot > 0 ? dot : input.value.length);
    });
  }
</script>

<Modal size="sm" layer="dialog" labelledby="{uid}-title" onclose={() => onresolve(null)}>
  <form onsubmit={submit} novalidate>
    <div class="body">
      <h2 id="{uid}-title">{options.title}</h2>
      {#if options.label}<label for="{uid}-input">{options.label}</label>{/if}
      <span use:selectStem>
        <TextField
          id="{uid}-input"
          bind:value
          placeholder={options.placeholder}
          invalid={touched && !!error}
          aria-describedby="{uid}-error"
          data-autofocus=""
          oninput={() => (touched = true)}
        />
      </span>
      <p id="{uid}-error" class="error" aria-live="polite">{touched && error ? error : ""}</p>
    </div>
    <div class="footer">
      <Button onclick={() => onresolve(null)}>{t("ui.dialog.cancel")}</Button>
      <Button type="submit" variant="primary" disabled={touched && !!error}>{options.confirmLabel ?? t("ui.dialog.ok")}</Button>
    </div>
  </form>
</Modal>

<style>
  .body {
    padding: var(--space-6) var(--space-6) var(--space-2);
  }
  h2 {
    margin: 0 0 var(--space-4);
    font-size: var(--font-size-xl);
    font-weight: 600;
  }
  label {
    display: block;
    margin-bottom: var(--space-1);
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    font-weight: 500;
  }
  span {
    display: block;
  }
  .error {
    min-height: 1.25rem;
    margin: var(--space-1) 0 0;
    color: var(--color-danger);
    font-size: var(--font-size-sm);
  }
  .footer {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-6) var(--space-6);
  }
</style>
