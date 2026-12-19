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
  import { formatKey } from "./lib/keymaps";
  import DialogHost from "./lib/ui/dialogs/DialogHost.svelte";
  import { Minimize2 } from "./lib/ui/icons";
  import Kbd from "./lib/ui/kit/Kbd.svelte";
  import MenuHost from "./lib/ui/kit/MenuHost.svelte";
  import TooltipHost from "./lib/ui/kit/TooltipHost.svelte";
  import MainArea from "./lib/ui/MainArea.svelte";
  import ModalHost from "./lib/ui/ModalHost.svelte";
  import { runCommand, shortcutFor } from "./lib/ui/shortcuts";
  import Sidebar from "./lib/ui/sidebar/Sidebar.svelte";
  import StatusBar from "./lib/ui/StatusBar.svelte";
  import TopBar from "./lib/ui/TopBar.svelte";

  const layout = $derived(settings.value.layout);
  const zen = $derived(uiState.zen);

  let windowWidth = $state(globalThis.innerWidth ?? 1200);
  const compact = $derived(windowWidth < 860);

  // Zen mode hides every control, so its exit must stay discoverable: the exit button is
  // shown when zen starts and whenever the pointer moves, then fades out; Escape also leaves.
  const ZEN_HINT_MS = 2500;
  let zenExitVisible = $state(false);
  let zenTimer: ReturnType<typeof setTimeout> | undefined;

  function showZenExit() {
    if (!uiState.zen) return;
    zenExitVisible = true;
    clearTimeout(zenTimer);
    zenTimer = setTimeout(() => (zenExitVisible = false), ZEN_HINT_MS);
  }

  $effect(() => {
    if (zen) showZenExit();
    else {
      clearTimeout(zenTimer);
      zenExitVisible = false;
    }
  });

  function onKeydown(event: KeyboardEvent) {
    // Bubble phase: the editor, menus and dialogs get Escape first. Vim needs Escape for itself.
    if (event.key !== "Escape" || event.defaultPrevented || !uiState.zen || uiState.modal !== null) return;
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if (settings.value.keybindings.preset === "vim") return;
    if (event.target instanceof Element && event.target.closest(".cm-panels, [role=dialog], [role=menu]")) return;
    uiState.zen = false;
  }
</script>

<svelte:window bind:innerWidth={windowWidth} onkeydown={onKeydown} onpointermove={showZenExit} />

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
      class:visible={zenExitVisible}
      type="button"
      onclick={() => runCommand("view.toggleZen")}
    >
      <Minimize2 strokeWidth={1.75} aria-hidden="true" />
      <span>{t("ui.zen.exit")}</span>
      <Kbd keys={settings.value.keybindings.preset === "vim" ? shortcutFor("view.toggleZen") : formatKey("escape")} />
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
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    height: var(--size-control);
    padding: 0 var(--space-3);
    font-size: var(--font-size-md);
    box-shadow: var(--shadow-md);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-bg-elevated);
    color: var(--color-text-muted);
    opacity: 0;
    transition: opacity var(--duration-normal) var(--ease-out);
  }
  .zen-exit.visible,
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
