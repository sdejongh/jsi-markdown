<script lang="ts">
  import { documents } from "../core/documents.svelte";
  import { settings } from "../core/settings.svelte";
  import { uiState } from "../core/ui-state.svelte";
  import { Editor } from "../editor";
  import { t } from "../i18n/index.svelte";
  import { Preview } from "../markdown";
  import ExternalChangeBanner from "./ExternalChangeBanner.svelte";
  import FormatToolbar from "./FormatToolbar.svelte";
  import Welcome from "./Welcome.svelte";

  const MIN_RATIO = 0.15;
  const MAX_RATIO = 0.85;

  const layout = $derived(settings.value.layout);
  const mode = $derived(layout.viewMode);
  const doc = $derived(documents.active);
  const showEditor = $derived(mode !== "preview");
  const showPreview = $derived(mode === "split" || mode === "preview");

  let panes: HTMLDivElement;
  /** Ratio while dragging (committed to settings on release to avoid a settings write per pixel). */
  let dragRatio = $state<number | null>(null);
  const ratio = $derived(dragRatio ?? Math.min(MAX_RATIO, Math.max(MIN_RATIO, layout.splitRatio)));

  function clamp(value: number) {
    return Math.min(MAX_RATIO, Math.max(MIN_RATIO, value));
  }

  function onpointerdown(event: PointerEvent) {
    if (event.button !== 0) return;
    event.preventDefault();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    dragRatio = ratio;
  }

  let frame = 0;
  function onpointermove(event: PointerEvent) {
    if (dragRatio === null) return;
    const x = event.clientX;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const rect = panes.getBoundingClientRect();
      dragRatio = clamp((x - rect.left) / rect.width);
    });
  }

  function onpointerup() {
    if (dragRatio === null) return;
    cancelAnimationFrame(frame);
    layout.splitRatio = Math.round(dragRatio * 1000) / 1000;
    dragRatio = null;
  }

  function onkeydown(event: KeyboardEvent) {
    const step = event.shiftKey ? 0.1 : 0.02;
    if (event.key === "ArrowLeft") layout.splitRatio = clamp(ratio - step);
    else if (event.key === "ArrowRight") layout.splitRatio = clamp(ratio + step);
    else if (event.key === "Home") layout.splitRatio = MIN_RATIO;
    else if (event.key === "End") layout.splitRatio = MAX_RATIO;
    else if (event.key === "Enter") layout.splitRatio = 0.5;
    else return;
    event.preventDefault();
  }
</script>

<main class="main" class:resizing={dragRatio !== null} aria-label={t("ui.main.label")}>
  {#if doc}
    {#if doc.externallyModified}
      <ExternalChangeBanner {doc} />
    {/if}
    {#if layout.toolbarVisible && showEditor && !uiState.zen}
      <FormatToolbar />
    {/if}
  {/if}
  <div bind:this={panes} class="panes" class:hidden={!doc}>
    <!-- The editor stays mounted in every mode so its state (undo, selection, scroll) survives. -->
    <section
      class="pane editor-pane"
      class:hidden={!showEditor}
      style:flex-basis={showPreview ? `${ratio * 100}%` : "100%"}
      aria-label={t("ui.main.editor")}
    >
      <Editor />
    </section>
    {#if mode === "split"}
      <!-- A focusable separator is an interactive widget (WAI-ARIA window splitter). -->
      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
      <div
        class="splitter"
        role="separator"
        aria-orientation="vertical"
        aria-label={t("ui.main.splitter")}
        aria-valuemin={MIN_RATIO * 100}
        aria-valuemax={MAX_RATIO * 100}
        aria-valuenow={Math.round(ratio * 100)}
        tabindex="0"
        {onpointerdown}
        {onpointermove}
        {onpointerup}
        onpointercancel={onpointerup}
        ondblclick={() => (layout.splitRatio = 0.5)}
        {onkeydown}
      ></div>
    {/if}
    {#if showPreview && doc}
      <section class="pane preview-pane" aria-label={t("ui.main.preview")}>
        <Preview />
      </section>
    {/if}
  </div>
  {#if !doc}
    <Welcome />
  {/if}
</main>

<style>
  .main {
    position: relative;
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
    min-height: 0;
    background: var(--editor-bg);
  }
  .panes {
    display: flex;
    flex: 1;
    min-height: 0;
  }
  .hidden {
    display: none;
  }
  .pane {
    position: relative;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  }
  .pane > :global(*) {
    height: 100%;
  }
  .editor-pane {
    flex-grow: 0;
    flex-shrink: 0;
  }
  .preview-pane {
    flex: 1;
  }
  .splitter {
    position: relative;
    flex: none;
    width: 1px;
    background: var(--color-separator);
    cursor: col-resize;
    touch-action: none;
    z-index: 1;
  }
  /* Wider invisible hit area */
  .splitter::before {
    content: "";
    position: absolute;
    inset: 0 -4px;
  }
  .splitter::after {
    content: "";
    position: absolute;
    inset: 0 -1px;
    background: var(--color-accent);
    opacity: 0;
    transition: opacity var(--duration-fast) var(--ease-out);
  }
  .splitter:hover::after,
  .splitter:focus-visible::after,
  .resizing .splitter::after {
    opacity: 1;
    transition-delay: 80ms;
  }
  .splitter:focus-visible {
    outline: none;
  }
  .resizing {
    cursor: col-resize;
    user-select: none;
  }
  .resizing .pane {
    pointer-events: none;
  }
</style>
