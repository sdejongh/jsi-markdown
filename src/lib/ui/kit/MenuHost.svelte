<script lang="ts">
  import { tick } from "svelte";
  import { Check } from "../icons";
  import { menuStore, type MenuAction, type MenuEntry } from "../menu.svelte";

  const request = $derived(menuStore.current);

  let element: HTMLDivElement | undefined = $state();
  let position = $state({ left: 0, top: 0, ready: false });
  let activeIndex = $state(-1);

  const actionable = (entry: MenuEntry): entry is MenuAction =>
    (entry.kind ?? "item") === "item" && !(entry as MenuAction).disabled;

  // Position the menu once it is rendered and measurable, clamped to the viewport.
  $effect(() => {
    const current = request;
    if (!current) return;
    position = { left: 0, top: 0, ready: false };
    activeIndex = -1;
    void tick().then(() => {
      if (!element || menuStore.current !== current) return;
      const width = element.offsetWidth;
      const height = element.offsetHeight;
      const margin = 6;
      let left: number;
      let top: number;
      if (current.anchor) {
        const rect = current.anchor.getBoundingClientRect();
        left = current.align === "end" ? rect.right - width : rect.left;
        top = rect.bottom + 4;
        if (top + height > innerHeight - margin) top = Math.max(margin, rect.top - height - 4);
      } else {
        left = current.x ?? 0;
        top = current.y ?? 0;
        if (top + height > innerHeight - margin) top = Math.max(margin, top - height);
      }
      left = Math.max(margin, Math.min(left, innerWidth - width - margin));
      top = Math.max(margin, Math.min(top, innerHeight - height - margin));
      position = { left, top, ready: true };
      // The menu is hidden until `ready` is rendered, and a hidden element cannot take focus.
      void tick().then(() => {
        if (menuStore.current === current) element?.focus();
      });
      // Keyboard-opened dropdowns highlight the first item.
      if (current.anchor) move(1);
    });
  });

  function move(delta: 1 | -1, from = activeIndex) {
    const items = request?.items ?? [];
    if (!items.length) return;
    let index = from;
    for (let i = 0; i < items.length; i++) {
      index = (index + delta + items.length) % items.length;
      if (actionable(items[index])) {
        activeIndex = index;
        element?.querySelector<HTMLElement>(`[data-index="${index}"]`)?.scrollIntoView({ block: "nearest" });
        return;
      }
    }
  }

  function choose(entry: MenuEntry) {
    if (!actionable(entry)) return;
    menuStore.close();
    // Run after the menu closed and focus went back, so editor commands see the editor focused.
    queueMicrotask(() => entry.run());
  }

  function onkeydown(event: KeyboardEvent) {
    const items = request?.items ?? [];
    switch (event.key) {
      case "ArrowDown":
        move(1);
        break;
      case "ArrowUp":
        move(-1);
        break;
      case "Home":
        move(1, -1);
        break;
      case "End":
        move(-1, items.length);
        break;
      case "Enter":
      case " ":
        if (activeIndex >= 0) choose(items[activeIndex]);
        break;
      case "Escape":
        menuStore.close();
        break;
      case "Tab":
        menuStore.close();
        break;
      default: {
        if (event.key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey) return;
        // Type-ahead: jump to the next item starting with the typed letter.
        const letter = event.key.toLowerCase();
        for (let i = 1; i <= items.length; i++) {
          const index = (activeIndex + i) % items.length;
          const entry = items[index];
          if (actionable(entry) && entry.label.toLowerCase().startsWith(letter)) {
            activeIndex = index;
            break;
          }
        }
      }
    }
    event.preventDefault();
    event.stopPropagation();
  }
</script>

<svelte:window
  onpointerdown={(event) => {
    if (request && element && !element.contains(event.target as Node)) menuStore.close(false);
  }}
  onblur={() => request && menuStore.close(false)}
  onresize={() => request && menuStore.close(false)}
/>

{#if request}
  <div
    bind:this={element}
    class="menu"
    class:ready={position.ready}
    role="menu"
    aria-label={request.label}
    tabindex="-1"
    style:left="{position.left}px"
    style:top="{position.top}px"
    {onkeydown}
    oncontextmenu={(event) => event.preventDefault()}
  >
    {#each request.items as entry, index (index)}
      {#if entry.kind === "separator"}
        <div class="separator" role="separator"></div>
      {:else if entry.kind === "heading"}
        <div class="heading" role="presentation">{entry.label}</div>
      {:else}
        {@const Icon = entry.icon}
        <div
          class="item"
          class:active={index === activeIndex}
          class:danger={entry.danger}
          class:disabled={entry.disabled}
          role={entry.checked === undefined ? "menuitem" : "menuitemcheckbox"}
          aria-checked={entry.checked === undefined ? undefined : entry.checked}
          aria-disabled={entry.disabled || undefined}
          data-index={index}
          tabindex="-1"
          onpointermove={() => {
            if (!entry.disabled) activeIndex = index;
          }}
          onclick={() => choose(entry)}
          onkeydown={() => {}}
        >
          <span class="icon">
            {#if entry.checked}
              <Check strokeWidth={2} aria-hidden="true" />
            {:else if Icon}
              <Icon strokeWidth={1.75} aria-hidden="true" />
            {/if}
          </span>
          <span class="label">{entry.label}</span>
          {#if entry.shortcut}<span class="shortcut">{entry.shortcut}</span>{/if}
        </div>
      {/if}
    {/each}
  </div>
{/if}

<style>
  .menu {
    position: fixed;
    z-index: var(--z-dropdown);
    min-width: 13rem;
    max-width: 22rem;
    max-height: calc(100vh - 12px);
    overflow-y: auto;
    padding: var(--space-1);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    background: var(--color-bg-elevated);
    box-shadow: var(--shadow-md);
    visibility: hidden;
    font-size: var(--font-size-md);
  }
  .menu.ready {
    visibility: visible;
    animation: appear var(--duration-fast) var(--ease-out);
  }
  .menu:focus-visible {
    outline: none;
  }
  .item {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    height: 1.75rem;
    padding: 0 var(--space-2);
    border-radius: var(--radius-sm);
    color: var(--color-text);
    user-select: none;
  }
  .item.active {
    background: var(--color-bg-hover);
  }
  .item.danger {
    color: var(--color-danger);
  }
  .item.disabled {
    color: var(--color-text-disabled);
  }
  .icon {
    display: grid;
    place-items: center;
    width: var(--size-icon);
    flex: none;
    color: var(--color-text-muted);
  }
  .danger .icon {
    color: inherit;
  }
  .icon :global(svg) {
    width: var(--size-icon-sm);
    height: var(--size-icon-sm);
  }
  .label {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .shortcut {
    margin-left: var(--space-4);
    color: var(--color-text-faint);
    font-size: var(--font-size-sm);
    white-space: nowrap;
  }
  .separator {
    height: 1px;
    margin: var(--space-1) calc(-1 * var(--space-1));
    background: var(--color-separator);
  }
  .heading {
    padding: var(--space-1) var(--space-2) 2px;
    color: var(--color-text-faint);
    font-size: var(--font-size-xs);
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  @keyframes appear {
    from {
      opacity: 0;
      transform: translateY(-2px);
    }
  }
</style>
