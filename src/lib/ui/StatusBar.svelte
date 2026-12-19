<script lang="ts">
  import { documents } from "../core/documents.svelte";
  import { settings } from "../core/settings.svelte";
  import { uiState } from "../core/ui-state.svelte";
  import { getLocale, t } from "../i18n/index.svelte";
  import { formatKey, modalStatus, pendingSequence, presets } from "../keymaps";
  import { mcpStatus } from "../mcp";
  import { renderThemes } from "../themes";
  import { Bot, Keyboard, Palette } from "./icons";
  import { menuStore, type MenuEntry } from "./menu.svelte";
  import { runCommand } from "./shortcuts";
  import { formatCount, textStats, type TextStats } from "./text-stats";
  import { tooltip } from "./tooltip.svelte";

  let { compact = false }: { compact?: boolean } = $props();

  const doc = $derived(documents.active);
  const cursor = $derived(uiState.cursor);
  const locale = $derived(getLocale());

  // Word count: debounced on edits (longer for very large documents), immediate on tab switch.
  let stats = $state<TextStats | null>(null);
  let countedId: string | null = null;
  $effect(() => {
    const current = doc;
    if (!current) {
      stats = null;
      countedId = null;
      return;
    }
    const id = current.id;
    void current.version;
    const delay = countedId !== id ? 0 : 350;
    const timer = setTimeout(() => {
      const text = documents.getText(id);
      stats = textStats(text);
      countedId = id;
    }, delay);
    return () => clearTimeout(timer);
  });

  const preset = $derived(presets.find((p) => p.id === settings.value.keybindings.preset));
  const vimMode = $derived(modalStatus());
  const pending = $derived(pendingSequence());
  const theme = $derived(renderThemes.find((th) => th.id === settings.value.preview.theme));
  const mcp = $derived(mcpStatus());
  const mcpState = $derived(!settings.value.mcp.enabled ? "off" : mcp.error ? "error" : mcp.running ? "on" : "starting");
  const zoom = $derived(settings.value.appearance.contentZoom);

  let themeButton: HTMLButtonElement | null = $state(null);
  let presetButton: HTMLButtonElement | null = $state(null);

  function openThemeMenu() {
    if (!themeButton) return;
    const items: MenuEntry[] = renderThemes.map((th) => ({
      label: th.name,
      checked: th.id === settings.value.preview.theme,
      run: () => (settings.value.preview.theme = th.id),
    }));
    items.push({ kind: "separator" }, { label: t("ui.status.moreThemes"), run: () => uiState.openModal("settings", "preview") });
    menuStore.open({ items, anchor: themeButton, align: "end", label: t("ui.status.renderTheme") });
  }

  function openPresetMenu() {
    if (!presetButton) return;
    const items: MenuEntry[] = presets.map((p) => ({
      label: p.name,
      checked: p.id === settings.value.keybindings.preset,
      run: () => (settings.value.keybindings.preset = p.id),
    }));
    items.push({ kind: "separator" }, { label: t("ui.status.customize"), run: () => runCommand("app.keybindings") });
    menuStore.open({ items, anchor: presetButton, align: "end", label: t("ui.status.keymap") });
  }
</script>

<footer class="statusbar" aria-label={t("ui.status.label")}>
  <div class="group">
    {#if doc}
      {#if cursor}
        <button type="button" class="item" use:tooltip={t("ui.status.goToLine")} onclick={() => runCommand("edit.goToLine")}>
          {t("ui.status.position", { line: cursor.line, column: cursor.column })}
          {#if cursor.selectionLength > 0}
            <span class="dim">
              {cursor.selections > 1
                ? t("ui.status.selections", { count: cursor.selections, chars: formatCount(cursor.selectionLength, locale) })
                : t("ui.status.selected", { chars: formatCount(cursor.selectionLength, locale) })}
            </span>
          {/if}
        </button>
      {/if}
      {#if stats}
        <span class="item static">
          {t("ui.status.words", { count: formatCount(stats.words, locale) })}
          {#if !compact}<span class="dim">· {t("ui.status.chars", { count: formatCount(stats.characters, locale) })}</span>{/if}
        </span>
      {/if}
    {/if}
  </div>

  <div class="group end">
    {#if pending}
      <span class="item static pending" aria-live="polite">{formatKey(pending)} …</span>
    {/if}
    {#if vimMode}
      <span class="item static mode" aria-live="polite">{vimMode}</span>
    {/if}
    {#if doc && !compact}
      <button
        type="button"
        class="item"
        use:tooltip={t("ui.status.eolTooltip")}
        onclick={() => {
          doc.eol = doc.eol === "\n" ? "\r\n" : "\n";
          doc.dirty = true;
        }}
      >
        {doc.eol === "\n" ? "LF" : "CRLF"}
      </button>
    {/if}
    <button bind:this={presetButton} type="button" class="item" aria-haspopup="menu" use:tooltip={t("ui.status.keymap")} onclick={openPresetMenu}>
      <Keyboard strokeWidth={1.75} aria-hidden="true" />
      {#if !compact}{preset?.name ?? settings.value.keybindings.preset}{/if}
    </button>
    {#if renderThemes.length}
      <button bind:this={themeButton} type="button" class="item" aria-haspopup="menu" use:tooltip={t("ui.status.renderTheme")} onclick={openThemeMenu}>
        <Palette strokeWidth={1.75} aria-hidden="true" />
        {#if !compact}{theme?.name ?? settings.value.preview.theme}{/if}
      </button>
    {/if}
    {#if zoom !== 1}
      <button type="button" class="item" use:tooltip={t("ui.status.zoomReset")} onclick={() => runCommand("view.zoomReset")}>
        {Math.round(zoom * 100)} %
      </button>
    {/if}
    <button
      type="button"
      class="item mcp {mcpState}"
      use:tooltip={t(`ui.status.mcp.${mcpState}`, { url: mcp.url ?? "", error: mcp.error ?? "" })}
      aria-label={t(`ui.status.mcp.${mcpState}`, { url: mcp.url ?? "", error: mcp.error ?? "" })}
      onclick={() => uiState.openModal("settings", "mcp")}
    >
      <Bot strokeWidth={1.75} aria-hidden="true" />
      {#if mcpState !== "off"}<span class="led" aria-hidden="true"></span>{/if}
      {#if !compact}MCP{/if}
    </button>
  </div>
</footer>

<style>
  .statusbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    height: var(--size-statusbar);
    padding: 0 var(--space-2);
    border-top: 1px solid var(--color-separator);
    background: var(--color-bg-chrome);
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    flex: none;
    overflow: hidden;
  }
  .group {
    display: flex;
    align-items: center;
    gap: 2px;
    min-width: 0;
  }
  .item {
    display: inline-flex;
    align-items: center;
    gap: 0.3125rem;
    height: 1.25rem;
    padding: 0 0.375rem;
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: inherit;
    font-size: inherit;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
  button.item:hover {
    background: var(--color-bg-hover);
    color: var(--color-text);
  }
  .item :global(svg) {
    width: 0.8125rem;
    height: 0.8125rem;
    flex: none;
  }
  .dim {
    color: var(--color-text-faint);
  }
  .mode {
    padding: 0 0.4375rem;
    background: var(--color-accent-subtle);
    color: var(--color-accent);
    font-weight: 600;
    letter-spacing: 0.04em;
  }
  .pending {
    color: var(--color-text);
    font-weight: 500;
  }
  .mcp {
    position: relative;
  }
  .led {
    position: absolute;
    left: 1rem;
    top: 0.1875rem;
    width: 0.375rem;
    height: 0.375rem;
    border-radius: 50%;
    box-shadow: 0 0 0 1.5px var(--color-bg-chrome);
  }
  .mcp.on .led {
    background: var(--color-success);
  }
  .mcp.starting .led {
    background: var(--color-warning);
  }
  .mcp.error .led {
    background: var(--color-danger);
  }
  .mcp.on {
    color: var(--color-text);
  }
</style>
