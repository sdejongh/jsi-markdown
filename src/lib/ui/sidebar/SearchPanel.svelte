<script lang="ts" module>
  import type { SearchFileResult } from "../../core/types";

  // Survives switching sidebar panels.
  const search = $state({
    query: "",
    caseSensitive: false,
    wholeWord: false,
    regex: false,
    results: [] as SearchFileResult[],
    searchedFor: null as string | null,
    error: null as string | null,
    collapsed: {} as Record<string, boolean>,
  });
</script>

<script lang="ts">
  import { tick } from "svelte";
  import { documents } from "../../core/documents.svelte";
  import { editorBridge } from "../../core/editor-bridge";
  import { emit } from "../../core/events";
  import { basename, dirname } from "../../core/paths";
  import type { SearchMatch } from "../../core/types";
  import { workspace } from "../../core/workspace.svelte";
  import { getLocale, t } from "../../i18n/index.svelte";
  import { platform } from "../../platform";
  import { CaseSensitive, ChevronRight, FileText, Regex, Search, WholeWord, X } from "../icons";
  import Button from "../kit/Button.svelte";
  import IconButton from "../kit/IconButton.svelte";
  import TextField from "../kit/TextField.svelte";
  import { runCommand } from "../shortcuts";

  const MAX_RESULTS = 2000;
  const PREVIEW_CONTEXT = 32;

  let input: HTMLInputElement | null = $state(null);
  let busy = $state(false);
  let timer: ReturnType<typeof setTimeout> | null = null;
  let requestId = 0;

  const folder = $derived(workspace.folder);
  const total = $derived(search.results.reduce((sum, file) => sum + file.matches.length, 0));

  // Focus the query when the user opens the panel, but not when it is restored at startup.
  const STARTUP_MS = 2500;
  $effect(() => {
    if (!input || performance.now() < STARTUP_MS) return;
    input.focus();
    input.select();
  });

  function schedule() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(run, 300);
  }

  async function run() {
    if (timer) clearTimeout(timer);
    timer = null;
    const query = search.query;
    const root = folder;
    search.error = null;
    if (!query.trim() || !root) {
      search.results = [];
      search.searchedFor = null;
      return;
    }
    const id = ++requestId;
    busy = true;
    try {
      const results = await platform().searchInFiles(root, query, {
        caseSensitive: search.caseSensitive,
        wholeWord: search.wholeWord,
        regex: search.regex,
        maxResults: MAX_RESULTS,
      });
      if (id !== requestId) return;
      search.results = results;
      search.searchedFor = query;
    } catch (error) {
      if (id !== requestId) return;
      search.results = [];
      search.error = error instanceof Error ? error.message : String(error);
    } finally {
      if (id === requestId) busy = false;
    }
  }

  function toggle(option: "caseSensitive" | "wholeWord" | "regex") {
    search[option] = !search[option];
    void run();
  }

  function relativeDir(path: string): string {
    const dir = dirname(path);
    if (folder && dir.startsWith(folder)) return dir.slice(folder.length).replace(/^[\\/]/, "");
    return dir;
  }

  /** The line preview, trimmed around the match so it stays visible in a narrow sidebar. */
  function segments(match: SearchMatch) {
    const at = match.previewColumn;
    const start = Math.max(0, at - PREVIEW_CONTEXT);
    const prefix = (start > 0 ? "…" : "") + match.preview.slice(start, at).trimStart();
    const hit = match.preview.slice(at, at + match.length);
    const suffix = match.preview.slice(at + match.length);
    return { prefix, hit, suffix };
  }

  async function openMatch(path: string, match: SearchMatch) {
    const doc = await documents.open(path);
    if (!doc) return;
    await tick();
    // Give the editor a frame to create its state for a newly opened document.
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const bridge = editorBridge();
    if (!bridge) return;
    bridge.revealLine(match.line);
    const text = documents.getText(doc.id);
    let offset = 0;
    for (let line = 1; line < match.line; line++) {
      const next = text.indexOf("\n", offset);
      if (next < 0) break;
      offset = next + 1;
    }
    bridge.setSelection(offset + match.column, offset + match.column + match.length, doc.id);
    bridge.focus();
    // The editor is hidden in reading mode: the preview has to follow by itself.
    emit("preview:reveal", { docId: doc.id, line: match.line - 1 });
  }

  function onListKeydown(event: KeyboardEvent) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const items = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>("button.match, button.file")];
    const index = items.indexOf(event.target as HTMLElement);
    const next = items[event.key === "ArrowDown" ? index + 1 : index - 1];
    if (next) {
      event.preventDefault();
      next.focus();
    }
  }
</script>

{#if folder}
  <div class="form">
    <form
      role="search"
      onsubmit={(event) => {
        event.preventDefault();
        void run();
      }}
    >
      <TextField
        bind:element={input}
        bind:value={search.query}
        icon={Search}
        size="sm"
        placeholder={t("ui.search.placeholder")}
        aria-label={t("ui.search.placeholder")}
        invalid={!!search.error}
        oninput={schedule}
        onkeydown={(event) => {
          if (event.key === "Escape" && search.query) {
            event.stopPropagation();
            search.query = "";
            void run();
          }
        }}
      >
        {#snippet trailing()}
          <IconButton icon={CaseSensitive} size="sm" label={t("ui.search.matchCase")} active={search.caseSensitive} onclick={() => toggle("caseSensitive")} />
          <IconButton icon={WholeWord} size="sm" label={t("ui.search.wholeWord")} active={search.wholeWord} onclick={() => toggle("wholeWord")} />
          <IconButton icon={Regex} size="sm" label={t("ui.search.regex")} active={search.regex} onclick={() => toggle("regex")} />
        {/snippet}
      </TextField>
    </form>
    <div class="summary" aria-live="polite">
      {#if search.error}
        <span class="error">{search.error}</span>
      {:else if busy}
        {t("ui.search.searching")}
      {:else if search.searchedFor !== null}
        {#if total === 0}
          {t("ui.search.noResults")}
        {:else}
          {t(search.results.length === 1 ? "ui.search.summaryOne" : "ui.search.summary", { count: total.toLocaleString(getLocale()), files: search.results.length })}
          {#if total >= MAX_RESULTS}<span class="dim">· {t("ui.search.truncated")}</span>{/if}
        {/if}
      {/if}
      {#if search.results.length}
        <button
          type="button"
          class="link"
          onclick={() => {
            search.results = [];
            search.searchedFor = null;
            search.query = "";
          }}
        >
          <X strokeWidth={2} aria-hidden="true" />{t("ui.search.clear")}
        </button>
      {/if}
    </div>
  </div>
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <ul class="results" aria-label={t("ui.search.results")} onkeydown={onListKeydown}>
    {#each search.results as file (file.path)}
      {@const collapsed = search.collapsed[file.path]}
      <li>
        <button
          type="button"
          class="file"
          aria-expanded={!collapsed}
          title={file.path}
          onclick={() => (search.collapsed[file.path] = !collapsed)}
        >
          <span class="twisty" class:open={!collapsed}><ChevronRight strokeWidth={2} aria-hidden="true" /></span>
          <FileText class="file-icon" strokeWidth={1.75} aria-hidden="true" />
          <span class="name">{basename(file.path)}</span>
          <span class="dir">{relativeDir(file.path)}</span>
          <span class="count">{file.matches.length}</span>
        </button>
        {#if !collapsed}
          <ul>
            {#each file.matches as match, index (index)}
              {@const parts = segments(match)}
              <li>
                <button type="button" class="match" title={t("ui.search.line", { line: match.line })} onclick={() => openMatch(file.path, match)}>
                  <span class="text">{parts.prefix}<mark>{parts.hit}</mark>{parts.suffix}</span>
                </button>
              </li>
            {/each}
          </ul>
        {/if}
      </li>
    {/each}
  </ul>
{:else}
  <div class="empty">
    <Search class="empty-icon" strokeWidth={1.5} aria-hidden="true" />
    <p>{t("ui.search.noFolder")}</p>
    <Button variant="primary" size="sm" onclick={() => runCommand("file.openFolder")}>{t("ui.files.openFolder")}</Button>
  </div>
{/if}

<style>
  .form {
    padding: var(--space-1) var(--space-2) var(--space-2);
    flex: none;
  }
  .summary {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: 1.25rem;
    margin-top: var(--space-1);
    padding: 0 var(--space-1);
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }
  .error {
    color: var(--color-danger);
  }
  .dim {
    color: var(--color-text-faint);
  }
  .link {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    margin-left: auto;
    padding: 0 0.25rem;
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }
  .link:hover {
    color: var(--color-text);
    background: var(--color-bg-hover);
  }
  .link :global(svg) {
    width: 0.75rem;
    height: 0.75rem;
  }
  .results {
    flex: 1;
    min-height: 0;
    overflow: auto;
    margin: 0;
    padding: 0 var(--space-1) var(--space-3);
    list-style: none;
  }
  .results ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .file,
  .match {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    width: 100%;
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    text-align: left;
    white-space: nowrap;
  }
  .file {
    height: 1.625rem;
    padding: 0 var(--space-2) 0 0.25rem;
    font-size: var(--font-size-md);
  }
  .file:hover,
  .match:hover {
    background: var(--color-bg-hover);
  }
  .twisty {
    display: grid;
    place-items: center;
    width: 0.875rem;
    flex: none;
    color: var(--color-text-faint);
    transition: transform var(--duration-fast) var(--ease-out);
  }
  .twisty.open {
    transform: rotate(90deg);
  }
  .twisty :global(svg) {
    width: 0.75rem;
    height: 0.75rem;
  }
  .file :global(.file-icon) {
    width: var(--size-icon-sm);
    height: var(--size-icon-sm);
    flex: none;
    color: var(--color-text-muted);
  }
  .name {
    flex: none;
    max-width: 60%;
    overflow: hidden;
    text-overflow: ellipsis;
    font-weight: 500;
  }
  .dir {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--color-text-faint);
    font-size: var(--font-size-sm);
  }
  .count {
    flex: none;
    min-width: 1.25rem;
    padding: 0 0.3125rem;
    border-radius: 999px;
    background: var(--color-bg-muted);
    color: var(--color-text-muted);
    font-size: var(--font-size-xs);
    text-align: center;
  }
  .match {
    min-height: 1.5rem;
    padding: 0.125rem var(--space-2) 0.125rem 2.25rem;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }
  .match .text {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  mark {
    border-radius: 2px;
    background: var(--color-highlight);
    color: var(--color-text);
  }
  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-8) var(--space-4);
    text-align: center;
  }
  .empty :global(.empty-icon) {
    width: 2rem;
    height: 2rem;
    color: var(--color-text-faint);
  }
  .empty p {
    margin: 0;
    color: var(--color-text-muted);
  }
</style>
