<script lang="ts">
  import type { Component } from "svelte";
  import { uiState } from "../../core/ui-state.svelte";
  import { t } from "../../i18n/index.svelte";
  import {
    Bot,
    Download,
    FileCode,
    Info,
    Keyboard,
    Palette,
    PenLine,
    SlidersHorizontal,
    X,
    type IconComponent,
  } from "../icons";
  import IconButton from "../kit/IconButton.svelte";
  import AboutSection from "./AboutSection.svelte";
  import EditorSection from "./EditorSection.svelte";
  import ExportSection from "./ExportSection.svelte";
  import GeneralSection from "./GeneralSection.svelte";
  import KeybindingsSection from "./KeybindingsSection.svelte";
  import MarkdownSection from "./MarkdownSection.svelte";
  import McpSection from "./McpSection.svelte";
  import PreviewSection from "./PreviewSection.svelte";
  import Modal from "../kit/Modal.svelte";

  type SectionId = "general" | "editor" | "preview" | "markdown" | "keybindings" | "export" | "mcp" | "about";

  const sections: { id: SectionId; icon: IconComponent; component: Component }[] = [
    { id: "general", icon: SlidersHorizontal, component: GeneralSection },
    { id: "editor", icon: PenLine, component: EditorSection },
    { id: "preview", icon: Palette, component: PreviewSection },
    { id: "markdown", icon: FileCode, component: MarkdownSection },
    { id: "keybindings", icon: Keyboard, component: KeybindingsSection },
    { id: "export", icon: Download, component: ExportSection },
    { id: "mcp", icon: Bot, component: McpSection },
    { id: "about", icon: Info, component: AboutSection },
  ];

  const initial = sections.find((section) => section.id === uiState.modalArg)?.id ?? "general";
  let current = $state<SectionId>(initial);
  const section = $derived(sections.find((s) => s.id === current)!);
  let content: HTMLDivElement | undefined = $state();
  let navButtons: HTMLButtonElement[] = $state([]);

  // Follow later requests for a specific section while the dialog is open (e.g. status bar MCP click).
  $effect(() => {
    const arg = uiState.modalArg;
    if (arg && sections.some((s) => s.id === arg)) current = arg as SectionId;
  });

  function select(id: SectionId) {
    current = id;
    if (content) content.scrollTop = 0;
  }

  function onNavKeydown(event: KeyboardEvent, index: number) {
    let next = -1;
    if (event.key === "ArrowDown") next = (index + 1) % sections.length;
    else if (event.key === "ArrowUp") next = (index - 1 + sections.length) % sections.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = sections.length - 1;
    if (next < 0) return;
    event.preventDefault();
    select(sections[next].id);
    navButtons[next]?.focus();
  }
</script>

<Modal size="xl" labelledby="settings-title" onclose={() => uiState.closeModal()}>
  <div class="settings">
    <nav aria-label={t("ui.settings.title")}>
      <h2 id="settings-title">{t("ui.settings.title")}</h2>
      <div role="tablist" aria-orientation="vertical" aria-label={t("ui.settings.sections")}>
        {#each sections as item, index (item.id)}
          {@const Icon = item.icon}
          <button
            bind:this={navButtons[index]}
            type="button"
            role="tab"
            id="settings-tab-{item.id}"
            aria-selected={item.id === current}
            aria-controls="settings-panel"
            tabindex={item.id === current ? 0 : -1}
            class:selected={item.id === current}
            data-autofocus={item.id === current ? "" : undefined}
            onclick={() => select(item.id)}
            onkeydown={(event) => onNavKeydown(event, index)}
          >
            <Icon strokeWidth={1.75} aria-hidden="true" />
            {t(`ui.settings.section.${item.id}`)}
          </button>
        {/each}
      </div>
    </nav>
    <div class="main">
      <header>
        <h3>{t(`ui.settings.section.${current}`)}</h3>
        <IconButton icon={X} label={t("ui.dialog.close")} onclick={() => uiState.closeModal()} />
      </header>
      <div bind:this={content} class="content" id="settings-panel" role="tabpanel" aria-labelledby="settings-tab-{current}">
        {#key current}
          <section.component />
        {/key}
      </div>
    </div>
  </div>
</Modal>

<style>
  .settings {
    display: flex;
    height: 100%;
    min-height: 0;
  }
  nav {
    width: 13rem;
    flex: none;
    padding: var(--space-4) var(--space-2);
    border-right: 1px solid var(--color-separator);
    background: var(--color-bg-subtle);
    overflow-y: auto;
  }
  h2 {
    margin: 0 0 var(--space-3);
    padding: 0 var(--space-2);
    font-size: var(--font-size-lg);
    font-weight: 600;
  }
  nav [role="tablist"] {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  nav button {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    height: 1.875rem;
    padding: 0 var(--space-2);
    border: 0;
    border-radius: var(--radius-md);
    background: transparent;
    color: var(--color-text-muted);
    text-align: left;
  }
  nav button :global(svg) {
    width: var(--size-icon-sm);
    height: var(--size-icon-sm);
    flex: none;
  }
  nav button:hover {
    background: var(--color-bg-hover);
    color: var(--color-text);
  }
  nav button.selected {
    background: var(--color-bg-active);
    color: var(--color-text);
    font-weight: 500;
  }
  .main {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--space-3) var(--space-3) var(--space-2) var(--space-6);
    flex: none;
  }
  h3 {
    margin: 0;
    font-size: var(--font-size-xl);
    font-weight: 600;
  }
  .content {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 0 var(--space-6) var(--space-6);
  }
  @media (max-width: 40rem) {
    nav {
      width: 3.25rem;
    }
    nav h2 {
      display: none;
    }
    nav button {
      justify-content: center;
      font-size: 0;
    }
  }
</style>
