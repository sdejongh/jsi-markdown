<script lang="ts">
  import type { ViewMode } from "../core/types";
  import { documents } from "../core/documents.svelte";
  import { settings } from "../core/settings.svelte";
  import { t } from "../i18n/index.svelte";
  import { BookOpen, Code, Columns2, Ellipsis, PanelLeft, PenLine, Share } from "./icons";
  import Button from "./kit/Button.svelte";
  import IconButton from "./kit/IconButton.svelte";
  import Segmented from "./kit/Segmented.svelte";
  import { menuStore } from "./menu.svelte";
  import { overflowMenu } from "./menus";
  import { runCommand, shortcutFor } from "./shortcuts";
  import Tabs from "./Tabs.svelte";

  let { compact = false }: { compact?: boolean } = $props();

  const layout = $derived(settings.value.layout);
  let overflowButton: HTMLButtonElement | null = $state(null);

  const modes = $derived([
    { value: "source" as ViewMode, label: t("ui.view.source"), icon: Code, shortcut: shortcutFor("view.mode.source") },
    { value: "split" as ViewMode, label: t("ui.view.split"), icon: Columns2, shortcut: shortcutFor("view.mode.split") },
    { value: "live" as ViewMode, label: t("ui.view.live"), icon: PenLine, shortcut: shortcutFor("view.mode.live") },
    { value: "preview" as ViewMode, label: t("ui.view.preview"), icon: BookOpen, shortcut: shortcutFor("view.mode.preview") },
  ]);
</script>

<header class="topbar">
  <IconButton
    icon={PanelLeft}
    label={layout.sidebarVisible ? t("ui.sidebar.hide") : t("ui.sidebar.show")}
    command="view.toggleSidebar"
    active={layout.sidebarVisible}
    onclick={() => runCommand("view.toggleSidebar")}
  />
  <div class="tabs-slot">
    <Tabs />
  </div>
  <div class="actions">
    <Segmented
      label={t("ui.view.label")}
      value={layout.viewMode}
      segments={modes}
      iconOnly={compact}
      size="sm"
      onchange={(mode) => runCommand(`view.mode.${mode}`)}
    />
    {#if compact}
      <IconButton
        icon={Share}
        label={t("ui.export.button")}
        command="export.dialog"
        disabled={!documents.active}
        onclick={() => runCommand("export.dialog")}
      />
    {:else}
      <Button
        size="sm"
        variant="ghost"
        icon={Share}
        disabled={!documents.active}
        tooltip={{ label: t("ui.export.tooltip"), shortcut: shortcutFor("export.dialog") }}
        onclick={() => runCommand("export.dialog")}
      >
        {t("ui.export.button")}
      </Button>
    {/if}
    <IconButton
      bind:element={overflowButton}
      icon={Ellipsis}
      label={t("ui.menu.more")}
      aria-haspopup="menu"
      onclick={() =>
        overflowButton && menuStore.open({ items: overflowMenu(), anchor: overflowButton, align: "end", label: t("ui.menu.more") })}
    />
  </div>
</header>

<style>
  .topbar {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    height: var(--size-topbar);
    padding: 0 var(--space-2);
    border-bottom: 1px solid var(--color-separator);
    background: var(--color-bg-chrome);
    flex: none;
  }
  .tabs-slot {
    flex: 1;
    min-width: 0;
    height: 100%;
  }
  .actions {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    padding-left: var(--space-2);
    flex: none;
  }
</style>
