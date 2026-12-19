<script lang="ts">
  import { listCommands } from "../core/commands.svelte";
  import { t } from "../i18n/index.svelte";
  import {
    Bold,
    Code,
    Heading,
    Heading1,
    Heading2,
    Heading3,
    Heading4,
    Heading5,
    Heading6,
    Image,
    Italic,
    Link,
    List,
    ListChecks,
    ListOrdered,
    Pilcrow,
    Quote,
    Sigma,
    SquareCode,
    Strikethrough,
    Table,
    type IconComponent,
  } from "./icons";
  import IconButton from "./kit/IconButton.svelte";
  import { menuStore } from "./menu.svelte";
  import { commandItem } from "./menus";
  import { runCommand } from "./shortcuts";

  interface Tool {
    id: string;
    icon: IconComponent;
    label: string;
  }

  const registered = $derived(new Set(listCommands().map((command) => command.id)));

  const groups: Tool[][] = $derived([
    [
      { id: "format.bold", icon: Bold, label: t("ui.toolbar.bold") },
      { id: "format.italic", icon: Italic, label: t("ui.toolbar.italic") },
      { id: "format.strikethrough", icon: Strikethrough, label: t("ui.toolbar.strikethrough") },
      { id: "format.inlineCode", icon: Code, label: t("ui.toolbar.inlineCode") },
    ],
    [
      { id: "format.bulletList", icon: List, label: t("ui.toolbar.bulletList") },
      { id: "format.orderedList", icon: ListOrdered, label: t("ui.toolbar.orderedList") },
      { id: "format.taskList", icon: ListChecks, label: t("ui.toolbar.taskList") },
      { id: "format.blockquote", icon: Quote, label: t("ui.toolbar.quote") },
    ],
    [
      { id: "format.link", icon: Link, label: t("ui.toolbar.link") },
      { id: "insert.image", icon: Image, label: t("ui.toolbar.image") },
      { id: "insert.table", icon: Table, label: t("ui.toolbar.table") },
      { id: "format.codeBlock", icon: SquareCode, label: t("ui.toolbar.codeBlock") },
      { id: "insert.mathBlock", icon: Sigma, label: t("ui.toolbar.math") },
    ],
  ]);

  const headingIcons = [Heading1, Heading2, Heading3, Heading4, Heading5, Heading6];
  let headingButton: HTMLButtonElement | null = $state(null);

  function openHeadings() {
    if (!headingButton) return;
    menuStore.open({
      anchor: headingButton,
      label: t("ui.toolbar.headings"),
      items: [
        ...headingIcons.map((icon, index) =>
          commandItem(`format.heading${index + 1}`, { icon, label: t("ui.toolbar.heading", { level: index + 1 }) }),
        ),
        commandItem("format.paragraph", { icon: Pilcrow, label: t("ui.toolbar.paragraph") }),
      ],
    });
  }
</script>

<div class="toolbar" role="toolbar" aria-label={t("ui.toolbar.label")}>
  <IconButton
    bind:element={headingButton}
    icon={Heading}
    label={t("ui.toolbar.headings")}
    size="sm"
    keepFocus
    aria-haspopup="menu"
    disabled={!registered.has("format.heading1")}
    onclick={openHeadings}
  />
  {#each groups as group, index (index)}
    <span class="separator" aria-hidden="true"></span>
    {#each group as tool (tool.id)}
      <IconButton
        icon={tool.icon}
        label={tool.label}
        command={tool.id}
        size="sm"
        keepFocus
        disabled={!registered.has(tool.id)}
        onclick={() => runCommand(tool.id)}
      />
    {/each}
  {/each}
</div>

<style>
  .toolbar {
    display: flex;
    align-items: center;
    gap: 2px;
    height: var(--size-toolbar);
    padding: 0 var(--space-2);
    border-bottom: 1px solid var(--color-separator);
    background: var(--color-bg);
    overflow-x: auto;
    scrollbar-width: none;
    flex: none;
  }
  .separator {
    width: 1px;
    height: 1rem;
    margin: 0 var(--space-1);
    background: var(--color-separator);
    flex: none;
  }
</style>
