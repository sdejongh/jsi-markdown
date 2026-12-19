<!-- Lazily loads and shows the modal selected by `uiState.modal`. -->
<script lang="ts">
  import type { Component } from "svelte";
  import { uiState, type ModalId } from "../core/ui-state.svelte";

  const loaders: Record<ModalId, () => Promise<{ default: Component<any> }>> = {
    commandPalette: () => import("./palette/CommandPalette.svelte"),
    quickOpen: () => import("./palette/QuickOpen.svelte"),
    settings: () => import("./settings/SettingsDialog.svelte"),
    export: () => import("./export/ExportDialog.svelte"),
    about: () => import("./settings/AboutDialog.svelte"),
  };

  const cache = new Map<ModalId, Component<any>>();
  let loaded = $state<{ id: ModalId; component: Component<any> } | null>(null);

  $effect(() => {
    const id = uiState.modal;
    if (!id) {
      loaded = null;
      return;
    }
    const cached = cache.get(id);
    if (cached) {
      loaded = { id, component: cached };
      return;
    }
    let cancelled = false;
    loaders[id]()
      .then((module) => {
        cache.set(id, module.default);
        if (!cancelled && uiState.modal === id) loaded = { id, component: module.default };
      })
      .catch((error) => console.error(`[ui] cannot load modal "${id}"`, error));
    return () => (cancelled = true);
  });
</script>

{#if loaded && loaded.id === uiState.modal}
  {#key loaded.id}
    <loaded.component />
  {/key}
{/if}
