<script lang="ts">
  import { settings } from "../../core/settings.svelte";
  import { uiState } from "../../core/ui-state.svelte";
  import { t } from "../../i18n/index.svelte";
  import { renderThemes } from "../../themes";
  import { Check } from "../icons";
  import NumberField from "../kit/NumberField.svelte";
  import Toggle from "../kit/Toggle.svelte";
  import Row from "./Row.svelte";
  import { themeSample } from "./theme-sample";

  let customCss = $state(settings.value.preview.customCss);
  let timer: ReturnType<typeof setTimeout> | null = null;

  function onCssInput() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => (settings.value.preview.customCss = customCss), 400);
  }

  function schemeFor(scheme: "light" | "dark" | "auto"): "light" | "dark" {
    return scheme === "auto" ? uiState.resolvedTheme : scheme;
  }

  let cards: HTMLButtonElement[] = $state([]);

  function onkeydown(event: KeyboardEvent, index: number) {
    const columns = Math.max(1, Math.round((cards[0]?.parentElement?.clientWidth ?? 1) / (cards[0]?.offsetWidth || 1)));
    let next = -1;
    if (event.key === "ArrowRight") next = index + 1;
    else if (event.key === "ArrowLeft") next = index - 1;
    else if (event.key === "ArrowDown") next = index + columns;
    else if (event.key === "ArrowUp") next = index - columns;
    if (next < 0 || next >= renderThemes.length) return;
    event.preventDefault();
    settings.value.preview.theme = renderThemes[next].id;
    cards[next]?.focus();
  }
</script>

<Row label={t("ui.settings.preview.theme")} description={t("ui.settings.preview.themeHint")} stacked>
  {#if renderThemes.length}
    <div class="gallery" role="radiogroup" aria-label={t("ui.settings.preview.theme")}>
      {#each renderThemes as theme, index (theme.id)}
        {@const selected = theme.id === settings.value.preview.theme}
        <button
          bind:this={cards[index]}
          type="button"
          class="card"
          class:selected
          role="radio"
          aria-checked={selected}
          tabindex={selected || (index === 0 && !renderThemes.some((th) => th.id === settings.value.preview.theme)) ? 0 : -1}
          onclick={() => (settings.value.preview.theme = theme.id)}
          onkeydown={(event) => onkeydown(event, index)}
        >
          <div class="sample" use:themeSample={{ id: theme.id, scheme: schemeFor(theme.scheme) }}></div>
          <div class="meta">
            <span class="name">
              {theme.name}
              {#if selected}<Check strokeWidth={2.25} aria-hidden="true" />{/if}
            </span>
            <span class="description">{t(theme.description)}</span>
          </div>
        </button>
      {/each}
    </div>
  {:else}
    <p class="muted">{t("ui.settings.preview.noThemes")}</p>
  {/if}
</Row>
<Row label={t("ui.settings.preview.fontSize")} for="set-preview-size">
  <NumberField
    id="set-preview-size"
    value={settings.value.preview.fontSize}
    min={10}
    max={32}
    unit="px"
    onchange={(value) => (settings.value.preview.fontSize = value)}
  />
</Row>
<Row label={t("ui.settings.preview.scrollSync")} description={t("ui.settings.preview.scrollSyncHint")}>
  <Toggle label={t("ui.settings.preview.scrollSync")} bind:checked={settings.value.preview.scrollSync} />
</Row>
<Row label={t("ui.settings.preview.customCss")} description={t("ui.settings.preview.customCssHint")} for="set-css" stacked>
  <textarea
    id="set-css"
    rows="6"
    spellcheck="false"
    placeholder={".markdown-body h1 {\n  letter-spacing: -0.02em;\n}"}
    bind:value={customCss}
    oninput={onCssInput}
    onblur={() => (settings.value.preview.customCss = customCss)}
  ></textarea>
</Row>

<style>
  .gallery {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(11.5rem, 1fr));
    gap: var(--space-3);
    width: 100%;
  }
  .card {
    display: flex;
    flex-direction: column;
    padding: 0;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    background: var(--color-bg-elevated);
    overflow: hidden;
    text-align: left;
    transition:
      border-color var(--duration-fast) var(--ease-out),
      box-shadow var(--duration-fast) var(--ease-out);
  }
  .card:hover {
    border-color: var(--color-border-strong);
  }
  .card.selected {
    border-color: var(--color-accent);
    box-shadow: 0 0 0 1px var(--color-accent);
  }
  .sample {
    height: 7.5rem;
    border-bottom: 1px solid var(--color-separator);
    pointer-events: none;
  }
  .meta {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: var(--space-2) var(--space-3);
  }
  .name {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    font-weight: 500;
  }
  .name :global(svg) {
    width: 0.875rem;
    height: 0.875rem;
    color: var(--color-accent);
  }
  .description {
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    line-height: 1.35;
  }
  textarea {
    width: 100%;
    min-height: 7rem;
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--color-border-strong);
    border-radius: var(--radius-md);
    background: var(--color-bg-input);
    font-family: var(--font-mono);
    font-size: var(--font-size-sm);
    line-height: 1.5;
    resize: vertical;
  }
  textarea:focus-visible {
    outline: 2px solid var(--color-focus-ring);
    outline-offset: 0;
    border-color: transparent;
  }
  .muted {
    margin: 0;
    color: var(--color-text-muted);
  }
</style>
