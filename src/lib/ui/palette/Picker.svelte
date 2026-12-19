<!--
  Shared list picker for the command palette and quick open: a combobox
  input over a listbox, fully keyboard driven.
-->
<script lang="ts" module>
  import type { IconComponent } from "../icons";

  export interface PickerItem {
    key: string;
    label: string;
    /** Matched character positions in `label`, for highlighting. */
    positions?: readonly number[];
    /** Secondary text after the label (dimmed). */
    description?: string;
    /** Right-aligned text (category). */
    detail?: string;
    /** Formatted shortcut shown as keycaps. */
    shortcut?: string | null;
    icon?: IconComponent;
    disabled?: boolean;
    /** Section heading shown above this item. */
    group?: string;
  }
</script>

<script lang="ts">
  import { tick } from "svelte";
  import { highlightSegments } from "../fuzzy";
  import Kbd from "../kit/Kbd.svelte";
  import Modal from "../kit/Modal.svelte";

  interface Props {
    label: string;
    placeholder: string;
    query: string;
    items: PickerItem[];
    emptyText: string;
    /** Text shown in the footer (keyboard hints). */
    footer?: string;
    onpick: (item: PickerItem) => void;
    onclose: () => void;
  }

  let { label, placeholder, query = $bindable(), items, emptyText, footer, onpick, onclose }: Props = $props();

  const uid = `picker-${Math.random().toString(36).slice(2, 8)}`;
  let active = $state(0);
  let list: HTMLUListElement | undefined = $state();

  // Reset the selection to the first enabled item when the list changes.
  $effect(() => {
    void items;
    const first = items.findIndex((item) => !item.disabled);
    active = first < 0 ? 0 : first;
    if (list) list.scrollTop = 0;
  });

  function move(delta: number) {
    if (!items.length) return;
    let index = active;
    for (let i = 0; i < items.length; i++) {
      index = Math.max(0, Math.min(items.length - 1, index + delta));
      if (!items[index].disabled || index === 0 || index === items.length - 1) break;
    }
    active = index;
    void tick().then(() => list?.querySelector(`#${uid}-${index}`)?.scrollIntoView({ block: "nearest" }));
  }

  function onkeydown(event: KeyboardEvent) {
    switch (event.key) {
      case "ArrowDown":
        move(1);
        break;
      case "ArrowUp":
        move(-1);
        break;
      case "PageDown":
        move(8);
        break;
      case "PageUp":
        move(-8);
        break;
      case "Enter": {
        const item = items[active];
        if (item && !item.disabled) onpick(item);
        break;
      }
      default:
        return;
    }
    event.preventDefault();
  }
</script>

<Modal {label} size="md" placement="top" {onclose}>
  <div class="picker">
    <input
      class="query"
      type="text"
      role="combobox"
      aria-expanded="true"
      aria-controls="{uid}-list"
      aria-activedescendant={items.length ? `${uid}-${active}` : undefined}
      aria-autocomplete="list"
      aria-label={label}
      autocomplete="off"
      spellcheck="false"
      {placeholder}
      data-autofocus=""
      bind:value={query}
      {onkeydown}
    />
    <ul bind:this={list} id="{uid}-list" class="list" role="listbox" aria-label={label}>
      {#each items as item, index (item.key)}
        {#if item.group}
          <li class="group" role="presentation">{item.group}</li>
        {/if}
        {@const Icon = item.icon}
        <li
          id="{uid}-{index}"
          class="item"
          class:active={index === active}
          class:disabled={item.disabled}
          role="option"
          aria-selected={index === active}
          aria-disabled={item.disabled || undefined}
          onpointermove={() => (active = index)}
          onclick={() => !item.disabled && onpick(item)}
          onkeydown={() => {}}
        >
          {#if Icon}<Icon class="icon" strokeWidth={1.75} aria-hidden="true" />{/if}
          <span class="label">
            {#each highlightSegments(item.label, item.positions ?? []) as segment, i (i)}
              {#if segment.match}<mark>{segment.text}</mark>{:else}{segment.text}{/if}
            {/each}
            {#if item.description}<span class="description">{item.description}</span>{/if}
          </span>
          {#if item.shortcut}<Kbd keys={item.shortcut} />{/if}
          {#if item.detail}<span class="detail">{item.detail}</span>{/if}
        </li>
      {:else}
        <li class="empty" role="presentation">{emptyText}</li>
      {/each}
    </ul>
    {#if footer}<div class="footer">{footer}</div>{/if}
  </div>
</Modal>

<style>
  .picker {
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  .query {
    height: 2.875rem;
    padding: 0 var(--space-4);
    border: 0;
    border-bottom: 1px solid var(--color-separator);
    background: transparent;
    font-size: var(--font-size-lg);
    flex: none;
  }
  .query:focus-visible {
    outline: none;
  }
  .query::placeholder {
    color: var(--color-text-faint);
  }
  .list {
    flex: 1;
    min-height: 0;
    max-height: 22rem;
    overflow-y: auto;
    margin: 0;
    padding: var(--space-1);
    list-style: none;
  }
  .group {
    padding: var(--space-2) var(--space-2) var(--space-1);
    color: var(--color-text-faint);
    font-size: var(--font-size-xs);
    font-weight: 600;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }
  .group:first-child {
    padding-top: var(--space-1);
  }
  .item {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: 2rem;
    padding: 0.25rem var(--space-2);
    border-radius: var(--radius-md);
    user-select: none;
  }
  .item.active {
    background: var(--color-accent-subtle);
  }
  .item.disabled {
    color: var(--color-text-disabled);
  }
  .item :global(.icon) {
    width: var(--size-icon);
    height: var(--size-icon);
    flex: none;
    color: var(--color-text-muted);
  }
  .label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  mark {
    background: transparent;
    color: var(--color-accent);
    font-weight: 600;
  }
  .disabled mark {
    color: inherit;
  }
  .description {
    margin-left: var(--space-2);
    color: var(--color-text-faint);
    font-size: var(--font-size-sm);
  }
  .detail {
    flex: none;
    color: var(--color-text-faint);
    font-size: var(--font-size-sm);
  }
  .empty {
    padding: var(--space-6) var(--space-4);
    color: var(--color-text-muted);
    text-align: center;
  }
  .footer {
    padding: var(--space-2) var(--space-4);
    border-top: 1px solid var(--color-separator);
    color: var(--color-text-faint);
    font-size: var(--font-size-xs);
    flex: none;
  }
</style>
