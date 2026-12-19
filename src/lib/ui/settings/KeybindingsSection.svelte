<script lang="ts">
  import { onDestroy, tick } from "svelte";
  import { getCommand, listCommands } from "../../core/commands.svelte";
  import { ask } from "../../core/dialogs";
  import { settings } from "../../core/settings.svelte";
  import type { KeymapPreset } from "../../core/types";
  import { t } from "../../i18n/index.svelte";
  import {
    chordFromEvent,
    findConflicts,
    formatKey,
    getBindingsFor,
    presets,
    resetAllUserKeys,
    resetUserKeys,
    setUserKeys,
  } from "../../keymaps";
  import { suspendKeymaps } from "../../keymaps";
  import { fuzzyMatch } from "../fuzzy";
  import { Plus, RotateCcw, Search, TriangleAlert, X } from "../icons";
  import Button from "../kit/Button.svelte";
  import IconButton from "../kit/IconButton.svelte";
  import Kbd from "../kit/Kbd.svelte";
  import Select from "../kit/Select.svelte";
  import TextField from "../kit/TextField.svelte";
  import Row from "./Row.svelte";

  const MAX_CHORDS = 4;

  let filter = $state("");
  let recording = $state<{ command: string; chords: string[] } | null>(null);
  let resume: (() => void) | null = null;

  const presetOptions = presets.map((preset) => ({ value: preset.id, label: preset.name }));
  const modalPreset = $derived(presets.find((p) => p.id === settings.value.keybindings.preset)?.modal ?? false);
  const hasOverrides = $derived(Object.keys(settings.value.keybindings.overrides).length > 0);

  interface Entry {
    id: string;
    title: string;
    category: string;
  }

  const entries = $derived(
    listCommands()
      .map((command): Entry => ({ id: command.id, title: t(command.title), category: t(`ui.category.${command.category}`) }))
      .sort((a, b) => a.category.localeCompare(b.category) || a.title.localeCompare(b.title)),
  );

  const filtered = $derived.by(() => {
    const query = filter.trim();
    if (!query) return entries;
    const lower = query.toLowerCase();
    return entries.filter((entry) => {
      if (fuzzyMatch(query, entry.title)) return true;
      if (entry.id.toLowerCase().includes(lower)) return true;
      // Search by shortcut text too ("ctrl+s").
      return getBindingsFor(entry.id).some((binding) => formatKey(binding.key).toLowerCase().includes(lower) || binding.key.includes(lower));
    });
  });

  const recordedKey = $derived(recording?.chords.join(" ") ?? "");
  const conflicts = $derived(recording && recordedKey ? findConflicts(recordedKey, recording.command) : []);

  function startRecording(command: string) {
    stopRecording();
    recording = { command, chords: [] };
    resume = suspendKeymaps();
    window.addEventListener("keydown", capture, true);
  }

  function stopRecording() {
    window.removeEventListener("keydown", capture, true);
    resume?.();
    resume = null;
    const command = recording?.command;
    recording = null;
    // Give the keyboard focus back to the row's "add" button (the recorder buttons are gone).
    if (command) {
      void tick().then(() =>
        document.querySelector<HTMLElement>(`[data-add-shortcut="${CSS.escape(command)}"]`)?.focus(),
      );
    }
  }

  function capture(event: KeyboardEvent) {
    if (!recording) return;
    // Let Tab move focus to the Save/Cancel buttons before any chord was typed.
    if (event.key === "Tab" && !event.ctrlKey && !event.altKey && !event.metaKey && recording.chords.length === 0) return;
    // Bare Enter saves and bare Escape cancels, so the recorder works without a mouse.
    const bare = !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey;
    if (bare && (event.key === "Escape" || event.key === "Enter")) {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Enter" && recording.chords.length) saveRecording();
      else if (event.key === "Escape") stopRecording();
      return;
    }
    const chord = chordFromEvent(event);
    event.preventDefault();
    event.stopPropagation();
    if (!chord) return; // modifier only
    if (recording.chords.length < MAX_CHORDS) recording.chords = [...recording.chords, chord];
  }

  function saveRecording() {
    if (!recording || !recording.chords.length) return;
    const key = recording.chords.join(" ");
    const current = getBindingsFor(recording.command).map((binding) => binding.key);
    if (!current.includes(key)) setUserKeys(recording.command, [...current, key]);
    stopRecording();
  }

  function removeKey(command: string, key: string) {
    const remaining = getBindingsFor(command)
      .map((binding) => binding.key)
      .filter((other) => other !== key);
    setUserKeys(command, remaining);
  }

  async function resetAll() {
    const answer = await ask({
      title: t("ui.keys.resetAllTitle"),
      message: t("ui.keys.resetAllMessage"),
      buttons: [
        { id: "reset", label: t("ui.keys.resetAll"), kind: "danger" },
        { id: "cancel", label: t("ui.dialog.cancel") },
      ],
      cancelId: "cancel",
    });
    if (answer === "reset") resetAllUserKeys();
  }

  function commandTitle(id: string): string {
    const command = getCommand(id);
    return command ? t(command.title) : id;
  }

  onDestroy(() => {
    window.removeEventListener("keydown", capture, true);
    resume?.();
    resume = null;
  });
</script>

<Row label={t("ui.keys.preset")} description={t("ui.keys.presetHint")} for="set-preset">
  <Select
    id="set-preset"
    value={settings.value.keybindings.preset}
    options={presetOptions}
    onchange={(value: KeymapPreset) => (settings.value.keybindings.preset = value)}
  />
</Row>
{#if modalPreset}
  <p class="note">{t("ui.keys.modalNote")}</p>
{/if}

<div class="toolbar">
  <TextField icon={Search} size="sm" bind:value={filter} placeholder={t("ui.keys.filter")} aria-label={t("ui.keys.filter")} class="filter" />
  <Button size="sm" variant="ghost" icon={RotateCcw} disabled={!hasOverrides} onclick={resetAll}>{t("ui.keys.resetAll")}</Button>
</div>

<div class="table" role="table" aria-label={t("ui.keys.tableLabel")}>
  {#each filtered as entry (entry.id)}
    {@const bindings = getBindingsFor(entry.id)}
    {@const custom = bindings.some((binding) => binding.source === "user") || entry.id in settings.value.keybindings.overrides}
    <div class="entry" class:recording={recording?.command === entry.id} role="row">
      <div class="command" role="cell">
        <span class="title">{entry.title}</span>
        <span class="meta">{entry.category}{#if custom} · <em>{t("ui.keys.custom")}</em>{/if}</span>
      </div>
      <div class="keys" role="cell">
        {#if recording?.command === entry.id}
          <div class="recorder" aria-live="polite">
            {#if recording.chords.length}
              <Kbd keys={recording.chords.map(formatKey).join(" ")} size="md" />
            {:else}
              <span class="hint">{t("ui.keys.pressKeys")}</span>
            {/if}
            <Button size="sm" variant="primary" data-recorder-action="" disabled={!recording.chords.length} onclick={saveRecording}>
              {t("ui.keys.save")}
            </Button>
            <Button size="sm" variant="ghost" data-recorder-action="" onclick={stopRecording}>{t("ui.dialog.cancel")}</Button>
          </div>
          {#if conflicts.length}
            <p class="conflict">
              <TriangleAlert strokeWidth={1.75} aria-hidden="true" />
              {t("ui.keys.conflict", { commands: conflicts.map(commandTitle).join(", ") })}
            </p>
          {:else if recording.chords.length}
            <p class="hint small">{t("ui.keys.multiChordHint")}</p>
          {/if}
        {:else}
          {#each bindings as binding (binding.key)}
            <span class="chip">
              <Kbd keys={formatKey(binding.key)} />
              <button
                type="button"
                class="remove"
                aria-label={t("ui.keys.remove", { key: formatKey(binding.key) })}
                onclick={() => removeKey(entry.id, binding.key)}
              >
                <X strokeWidth={2} aria-hidden="true" />
              </button>
            </span>
          {/each}
          <IconButton icon={Plus} size="sm" label={t("ui.keys.add")} data-add-shortcut={entry.id} onclick={() => startRecording(entry.id)} />
          {#if custom}
            <IconButton icon={RotateCcw} size="sm" label={t("ui.keys.reset")} onclick={() => resetUserKeys(entry.id)} />
          {/if}
        {/if}
      </div>
    </div>
  {:else}
    <p class="empty">{t("ui.keys.noMatch")}</p>
  {/each}
</div>

<style>
  .note {
    margin: var(--space-2) 0 0;
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-md);
    background: var(--color-accent-subtle);
    color: var(--color-text);
    font-size: var(--font-size-sm);
  }
  .toolbar {
    position: sticky;
    top: 0;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-3) 0 var(--space-2);
    background: var(--color-bg-elevated);
  }
  .toolbar :global(.filter) {
    flex: 1;
  }
  .table {
    display: flex;
    flex-direction: column;
  }
  .entry {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    min-height: 2.5rem;
    padding: var(--space-1) var(--space-2);
    border-radius: var(--radius-md);
  }
  .entry:hover {
    background: var(--color-bg-hover);
  }
  .entry.recording {
    background: var(--color-accent-subtle);
  }
  .command {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .meta {
    color: var(--color-text-faint);
    font-size: var(--font-size-xs);
  }
  .meta em {
    color: var(--color-accent);
    font-style: normal;
  }
  .keys {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-1);
    flex: none;
    max-width: 60%;
  }
  .chip {
    position: relative;
    display: inline-flex;
    align-items: center;
  }
  .remove {
    position: absolute;
    top: -0.375rem;
    right: -0.375rem;
    display: grid;
    opacity: 0;
    place-items: center;
    width: 0.875rem;
    height: 0.875rem;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: var(--color-text-muted);
    color: var(--color-bg);
  }
  .chip:hover .remove,
  .remove:focus-visible {
    opacity: 1;
  }
  .remove :global(svg) {
    width: 0.625rem;
    height: 0.625rem;
  }
  .recorder {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .hint {
    color: var(--color-text-muted);
    font-style: italic;
  }
  .small {
    flex-basis: 100%;
    margin: 0;
    font-size: var(--font-size-xs);
    text-align: right;
  }
  .conflict {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-1);
    flex-basis: 100%;
    margin: 0;
    color: var(--color-warning);
    font-size: var(--font-size-sm);
  }
  .conflict :global(svg) {
    width: 0.875rem;
    height: 0.875rem;
    flex: none;
  }
  .empty {
    padding: var(--space-6);
    color: var(--color-text-muted);
    text-align: center;
  }
</style>
