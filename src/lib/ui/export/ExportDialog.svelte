<script lang="ts">
  import { notify } from "../../core/dialogs";
  import { documents } from "../../core/documents.svelte";
  import { dirname, joinPath, stripExt } from "../../core/paths";
  import { settings } from "../../core/settings.svelte";
  import type { ExportFormat, PdfOptions } from "../../core/types";
  import { uiState } from "../../core/ui-state.svelte";
  import { exportDocument, listExportFormats, type ExportFormatInfo } from "../../export";
  import { t } from "../../i18n/index.svelte";
  import { platform } from "../../platform";
  import { renderThemes } from "../../themes";
  import { toast } from "../dialog-store.svelte";
  import { CircleAlert, X } from "../icons";
  import Button from "../kit/Button.svelte";
  import IconButton from "../kit/IconButton.svelte";
  import Modal from "../kit/Modal.svelte";
  import Select from "../kit/Select.svelte";
  import Toggle from "../kit/Toggle.svelte";
  import PdfSetup from "./PdfSetup.svelte";

  const LAST_FORMAT_KEY = "jsi-markdown.ui.lastExportFormat";

  const doc = documents.active;
  let formats = $state<ExportFormatInfo[] | null>(null);
  let loadError = $state<string | null>(null);
  let selected = $state<ExportFormat | null>(null);
  let busy = $state(false);
  let error = $state<string | null>(null);

  // Per-export options, initialised from the export defaults (changing them here does not change the defaults).
  let theme = $state(settings.value.export.theme ?? settings.value.preview.theme);
  let embedImages = $state(settings.value.export.embedImages);
  let pdf = $state<PdfOptions>($state.snapshot(settings.value.export.pdf));

  listExportFormats()
    .then((list) => {
      formats = list;
      const remembered = localStorage.getItem(LAST_FORMAT_KEY);
      selected = (list.find((f) => f.id === remembered) ?? list[0])?.id ?? null;
    })
    .catch((reason) => {
      formats = [];
      loadError = reason instanceof Error ? reason.message : String(reason);
    });

  const native = $derived(formats?.filter((f) => f.kind === "native") ?? []);
  const pandoc = $derived(formats?.filter((f) => f.kind === "pandoc") ?? []);
  const format = $derived(formats?.find((f) => f.id === selected) ?? null);
  const usesTheme = $derived(selected === "html" || selected === "pdf" || selected === "epub");
  const themeOptions = $derived(renderThemes.map((th) => ({ value: th.id, label: th.name })));

  function close() {
    if (!busy) uiState.closeModal();
  }

  async function run() {
    if (!doc || !format) return;
    error = null;
    const directory = doc.path ? dirname(doc.path) : (settings.value.export.lastDirectory ?? settings.value.workspace.folder);
    const fileName = `${stripExt(doc.name)}.${format.extension}`;
    const target = await platform().pickSavePath({
      title: t("ui.export.saveTitle", { format: format.label }),
      defaultPath: directory ? joinPath(directory, fileName) : fileName,
      filters: [{ name: format.label, extensions: [format.extension] }],
    });
    if (!target) return;
    busy = true;
    try {
      await exportDocument(doc.id, format.id, target, {
        theme: usesTheme ? theme : undefined,
        embedImages,
        pdf: $state.snapshot(pdf),
      });
      settings.value.export.lastDirectory = dirname(target);
      try {
        localStorage.setItem(LAST_FORMAT_KEY, format.id);
      } catch {
        // ignore
      }
      busy = false;
      uiState.closeModal();
      toast("success", t("ui.export.done", { name: target.split(/[\\/]/).pop() ?? target }), {
        detail: target,
        action: { label: t("ui.export.reveal"), run: () => platform().revealInFileManager(target) },
      });
    } catch (reason) {
      busy = false;
      error = reason instanceof Error ? reason.message : String(reason);
      notify("error", t("ui.export.failed", { format: format.label }), error);
    }
  }

  function onFormatKeydown(event: KeyboardEvent) {
    const list = formats ?? [];
    const index = list.findIndex((f) => f.id === selected);
    let next = -1;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") next = (index + 1) % list.length;
    else if (event.key === "ArrowUp" || event.key === "ArrowLeft") next = (index - 1 + list.length) % list.length;
    if (next < 0) return;
    event.preventDefault();
    selected = list[next].id;
    (event.currentTarget as HTMLElement).querySelector<HTMLElement>(`[data-format="${CSS.escape(list[next].id)}"]`)?.focus();
  }
</script>

{#snippet formatButton(item: ExportFormatInfo)}
  <button
    type="button"
    class="format"
    class:selected={item.id === selected}
    role="radio"
    aria-checked={item.id === selected}
    tabindex={item.id === selected ? 0 : -1}
    data-format={item.id}
    data-autofocus={item.id === selected ? "" : undefined}
    onclick={() => (selected = item.id)}
    ondblclick={run}
  >
    <span class="ext">.{item.extension}</span>
    <span class="label">{item.label}</span>
  </button>
{/snippet}

<Modal size="md" labelledby="export-title" onclose={close}>
  <header>
    <div>
      <h2 id="export-title">{t("ui.export.title")}</h2>
      {#if doc}<p class="subtitle">{doc.name}</p>{/if}
    </div>
    <IconButton icon={X} label={t("ui.dialog.close")} onclick={close} />
  </header>

  <div class="body">
    {#if formats === null}
      <p class="muted">{t("ui.export.loading")}</p>
    {:else if formats.length === 0}
      <p class="muted">{loadError ?? t("ui.export.noFormats")}</p>
    {:else}
      <!-- svelte-ignore a11y_interactive_supports_focus -->
      <div class="formats" role="radiogroup" aria-label={t("ui.export.format")} onkeydown={onFormatKeydown}>
        {#each native as item (item.id)}
          {@render formatButton(item)}
        {/each}
      </div>
      {#if pandoc.length}
        <h3>{t("ui.export.pandoc")}</h3>
        <!-- svelte-ignore a11y_interactive_supports_focus -->
        <div class="formats" role="radiogroup" aria-label={t("ui.export.pandoc")} onkeydown={onFormatKeydown}>
          {#each pandoc as item (item.id)}
            {@render formatButton(item)}
          {/each}
        </div>
      {/if}

      <div class="options">
        {#if usesTheme && themeOptions.length}
          <div class="line">
            <label for="export-theme">{t("ui.export.theme")}</label>
            <Select id="export-theme" bind:value={theme} options={themeOptions} />
          </div>
        {/if}
        {#if selected === "html" || selected === "epub"}
          <div class="line">
            <span>{t("ui.settings.export.embedImages")}</span>
            <Toggle label={t("ui.settings.export.embedImages")} bind:checked={embedImages} />
          </div>
        {/if}
        {#if selected === "pdf"}
          <PdfSetup bind:options={pdf} />
        {/if}
      </div>
    {/if}
    {#if error}
      <p class="error" role="alert"><CircleAlert strokeWidth={1.75} aria-hidden="true" />{error}</p>
    {/if}
  </div>

  <footer>
    <Button onclick={close} disabled={busy}>{t("ui.dialog.cancel")}</Button>
    <Button variant="primary" {busy} disabled={!format || !doc} onclick={run}>
      {busy ? t("ui.export.exporting") : t("ui.export.run")}
    </Button>
  </footer>
</Modal>

<style>
  header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    padding: var(--space-4) var(--space-3) var(--space-2) var(--space-6);
  }
  h2 {
    margin: 0;
    font-size: var(--font-size-xl);
    font-weight: 600;
  }
  .subtitle {
    margin: 2px 0 0;
    color: var(--color-text-muted);
  }
  .body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: var(--space-2) var(--space-6) var(--space-4);
  }
  h3 {
    margin: var(--space-4) 0 var(--space-2);
    color: var(--color-text-faint);
    font-size: var(--font-size-xs);
    font-weight: 600;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }
  .formats {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(7.5rem, 1fr));
    gap: var(--space-2);
  }
  .format {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    background: var(--color-bg-elevated);
    text-align: left;
    transition:
      border-color var(--duration-fast) var(--ease-out),
      background-color var(--duration-fast) var(--ease-out);
  }
  .format:hover {
    border-color: var(--color-border-strong);
  }
  .format.selected {
    border-color: var(--color-accent);
    background: var(--color-accent-subtle);
    box-shadow: 0 0 0 1px var(--color-accent);
  }
  .ext {
    color: var(--color-text-faint);
    font-family: var(--font-mono);
    font-size: var(--font-size-xs);
  }
  .format.selected .ext {
    color: var(--color-accent);
  }
  .label {
    font-weight: 500;
  }
  .options {
    display: grid;
    gap: var(--space-3);
    margin-top: var(--space-4);
  }
  .options:empty {
    display: none;
  }
  .line {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
  }
  .muted {
    color: var(--color-text-muted);
  }
  .error {
    display: flex;
    align-items: flex-start;
    gap: var(--space-2);
    margin: var(--space-3) 0 0;
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-md);
    background: var(--color-danger-subtle);
    color: var(--color-danger);
    overflow-wrap: anywhere;
  }
  .error :global(svg) {
    width: var(--size-icon);
    height: var(--size-icon);
    flex: none;
    margin-top: 1px;
  }
  footer {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-6) var(--space-6);
  }
</style>
