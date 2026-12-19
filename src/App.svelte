<!--
  Application shell: top bar, sidebar, main area, status bar, and the hosts
  for modals, dialogs, toasts, menus and tooltips.
-->
<script lang="ts">
  // Registers the DialogHost at import time (before bootstrap runs).
  import "./lib/ui/dialog-store.svelte";
  import { settings } from "./lib/core/settings.svelte";
  import { uiState } from "./lib/core/ui-state.svelte";
  import { t } from "./lib/i18n/index.svelte";
  import DialogHost from "./lib/ui/dialogs/DialogHost.svelte";
  import { Minimize2 } from "./lib/ui/icons";
  import MenuHost from "./lib/ui/kit/MenuHost.svelte";
  import TooltipHost from "./lib/ui/kit/TooltipHost.svelte";
  import MainArea from "./lib/ui/MainArea.svelte";
  import ModalHost from "./lib/ui/ModalHost.svelte";
  import { runCommand, shortcutFor } from "./lib/ui/shortcuts";
  import Sidebar from "./lib/ui/sidebar/Sidebar.svelte";
  import StatusBar from "./lib/ui/StatusBar.svelte";
  import TopBar from "./lib/ui/TopBar.svelte";
  import { tooltip } from "./lib/ui/tooltip.svelte";

  const layout = $derived(settings.value.layout);
  const zen = $derived(uiState.zen);

  let windowWidth = $state(globalThis.innerWidth ?? 1200);
  const compact = $derived(windowWidth < 860);
</script>

<svelte:window bind:innerWidth={windowWidth} />

<div class="app" class:zen class:compact>
  {#if !zen}
    <TopBar {compact} />
  {/if}
  <div class="body">
    {#if !zen && layout.sidebarVisible}
      <Sidebar maxWidth={Math.max(200, windowWidth * 0.45)} />
    {/if}
    <MainArea />
  </div>
  {#if !zen && layout.statusBarVisible}
    <StatusBar {compact} />
  {/if}
  {#if zen}
    <button
      class="zen-exit"
      type="button"
      aria-label={t("ui.zen.exit")}
      use:tooltip={{ label: t("ui.zen.exit"), shortcut: shortcutFor("view.toggleZen"), placement: "bottom" }}
      onclick={() => runCommand("view.toggleZen")}
    >
      <Minimize2 strokeWidth={1.75} aria-hidden="true" />
    </button>
  {/if}
</div>

<ModalHost />
<DialogHost />
<MenuHost />
<TooltipHost />

<style>
  .app {
    display: flex;
    flex-direction: column;
    height: 100%;
    background: var(--color-bg);
  }
  .body {
    display: flex;
    flex: 1;
    min-height: 0;
  }
  .zen-exit {
    position: fixed;
    top: var(--space-2);
    right: var(--space-3);
    z-index: var(--z-sticky);
    display: grid;
    place-items: center;
    width: var(--size-control);
    height: var(--size-control);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-bg-elevated);
    color: var(--color-text-muted);
    opacity: 0;
    transition: opacity var(--duration-normal) var(--ease-out);
  }
  .zen-exit:hover,
  .zen-exit:focus-visible {
    opacity: 1;
    color: var(--color-text);
  }
  .zen-exit :global(svg) {
    width: var(--size-icon);
    height: var(--size-icon);
  }
</style>
