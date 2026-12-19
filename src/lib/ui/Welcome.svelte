<script lang="ts">
  import { documents } from "../core/documents.svelte";
  import { basename, dirname } from "../core/paths";
  import { settings } from "../core/settings.svelte";
  import { workspace } from "../core/workspace.svelte";
  import { t } from "../i18n/index.svelte";
  import { BookOpen, FilePlus, FileText, Folder, FolderOpen, X } from "./icons";
  import Kbd from "./kit/Kbd.svelte";
  import { runCommand, shortcutFor } from "./shortcuts";

  const MAX_FILES = 7;
  const MAX_FOLDERS = 4;

  const recentFiles = $derived(settings.value.workspace.recentFiles.slice(0, MAX_FILES));
  const recentFolders = $derived(settings.value.workspace.recentFolders.slice(0, MAX_FOLDERS));

  const actions = $derived([
    { id: "file.new", icon: FilePlus, label: t("ui.welcome.newFile") },
    { id: "file.open", icon: FileText, label: t("ui.welcome.openFile") },
    { id: "file.openFolder", icon: FolderOpen, label: t("ui.welcome.openFolder") },
    { id: "app.welcomeGuide", icon: BookOpen, label: t("ui.welcome.guide") },
  ]);

  const hints = $derived(
    [
      { id: "app.commandPalette", label: t("ui.welcome.hint.palette") },
      { id: "app.quickOpen", label: t("ui.welcome.hint.quickOpen") },
      { id: "view.cycleMode", label: t("ui.welcome.hint.cycleMode") },
      { id: "app.settings", label: t("ui.welcome.hint.settings") },
    ].map((hint) => ({ ...hint, keys: shortcutFor(hint.id) })),
  );

  async function openRecentFile(path: string) {
    if (!(await documents.open(path))) forget("recentFiles", path);
  }

  async function openRecentFolder(path: string) {
    if (!(await workspace.openFolder(path))) forget("recentFolders", path);
  }

  function forget(list: "recentFiles" | "recentFolders", path: string) {
    settings.value.workspace[list] = settings.value.workspace[list].filter((p) => p !== path);
  }
</script>

<div class="welcome">
  <div class="content">
    <header>
      <div class="logo" aria-hidden="true">
        <svg viewBox="0 0 32 32"><rect x="2" y="6" width="28" height="20" rx="4" /><path d="M8 21V11l4 5 4-5v10M21 11v10m0 0-3-3m3 3 3-3" /></svg>
      </div>
      <h1>JSI Markdown</h1>
      <p>{t("ui.welcome.tagline")}</p>
    </header>

    <section class="actions" aria-label={t("ui.welcome.start")}>
      {#each actions as action (action.id)}
        {@const Icon = action.icon}
        <button type="button" class="action" onclick={() => runCommand(action.id)}>
          <Icon strokeWidth={1.75} aria-hidden="true" />
          <span class="label">{action.label}</span>
          <Kbd keys={shortcutFor(action.id)} />
        </button>
      {/each}
    </section>

    {#if recentFiles.length || recentFolders.length}
      <div class="recent">
        {#if recentFiles.length}
          <section>
            <h2>{t("ui.welcome.recentFiles")}</h2>
            <ul>
              {#each recentFiles as path (path)}
                <li>
                  <button type="button" class="recent-item" title={path} onclick={() => openRecentFile(path)}>
                    <FileText strokeWidth={1.75} aria-hidden="true" />
                    <span class="name">{basename(path)}</span>
                    <span class="dir">{dirname(path)}</span>
                  </button>
                  <button
                    type="button"
                    class="forget"
                    aria-label={t("ui.welcome.forget", { name: basename(path) })}
                    onclick={() => forget("recentFiles", path)}
                  >
                    <X strokeWidth={2} aria-hidden="true" />
                  </button>
                </li>
              {/each}
            </ul>
          </section>
        {/if}
        {#if recentFolders.length}
          <section>
            <h2>{t("ui.welcome.recentFolders")}</h2>
            <ul>
              {#each recentFolders as path (path)}
                <li>
                  <button type="button" class="recent-item" title={path} onclick={() => openRecentFolder(path)}>
                    <Folder strokeWidth={1.75} aria-hidden="true" />
                    <span class="name">{basename(path) || path}</span>
                    <span class="dir">{dirname(path)}</span>
                  </button>
                  <button
                    type="button"
                    class="forget"
                    aria-label={t("ui.welcome.forget", { name: basename(path) })}
                    onclick={() => forget("recentFolders", path)}
                  >
                    <X strokeWidth={2} aria-hidden="true" />
                  </button>
                </li>
              {/each}
            </ul>
          </section>
        {/if}
      </div>
    {/if}

    {#if hints.some((hint) => hint.keys)}
      <dl class="hints">
        {#each hints as hint (hint.id)}
          {#if hint.keys}
            <div>
              <dt>{hint.label}</dt>
              <dd><Kbd keys={hint.keys} /></dd>
            </div>
          {/if}
        {/each}
      </dl>
    {/if}
  </div>
</div>

<style>
  .welcome {
    position: absolute;
    inset: 0;
    display: flex;
    justify-content: center;
    overflow-y: auto;
    padding: var(--space-8) var(--space-6);
    background: var(--color-bg);
  }
  .content {
    width: 100%;
    max-width: 34rem;
    margin: auto 0;
    animation: rise var(--duration-normal) var(--ease-out);
  }
  header {
    margin-bottom: var(--space-6);
  }
  .logo svg {
    width: 2.5rem;
    height: 2.5rem;
    fill: none;
    stroke: var(--color-accent);
    stroke-width: 1.6;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  h1 {
    margin: var(--space-3) 0 var(--space-1);
    font-size: 1.5rem;
    font-weight: 600;
    letter-spacing: -0.01em;
  }
  header p {
    margin: 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-lg);
  }
  .actions {
    display: grid;
    gap: var(--space-1);
    margin-bottom: var(--space-6);
  }
  .action {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    height: 2.5rem;
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    background: var(--color-bg-elevated);
    font-size: var(--font-size-lg);
    text-align: left;
    transition:
      border-color var(--duration-fast) var(--ease-out),
      background-color var(--duration-fast) var(--ease-out);
  }
  .action:hover {
    border-color: var(--color-border-strong);
    background: var(--color-bg-subtle);
  }
  .action :global(svg) {
    width: 1.125rem;
    height: 1.125rem;
    color: var(--color-accent);
    flex: none;
  }
  .action .label {
    flex: 1;
  }
  .recent {
    display: grid;
    gap: var(--space-4);
    margin-bottom: var(--space-6);
  }
  h2 {
    margin: 0 0 var(--space-1);
    color: var(--color-text-faint);
    font-size: var(--font-size-xs);
    font-weight: 600;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    position: relative;
    display: flex;
    align-items: center;
  }
  .recent-item {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    flex: 1;
    min-width: 0;
    height: 1.875rem;
    padding: 0 2rem 0 var(--space-2);
    border: 0;
    border-radius: var(--radius-md);
    background: transparent;
    text-align: left;
  }
  .recent-item:hover {
    background: var(--color-bg-hover);
  }
  .recent-item :global(svg) {
    width: var(--size-icon-sm);
    height: var(--size-icon-sm);
    flex: none;
    color: var(--color-text-faint);
  }
  .name {
    flex: none;
    max-width: 60%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--color-accent);
  }
  .dir {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--color-text-faint);
    font-size: var(--font-size-sm);
  }
  .forget {
    position: absolute;
    right: var(--space-1);
    display: grid;
    place-items: center;
    width: 1.375rem;
    height: 1.375rem;
    padding: 0;
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--color-text-faint);
    opacity: 0;
  }
  li:hover .forget,
  .forget:focus-visible {
    opacity: 1;
  }
  .forget:hover {
    background: var(--color-bg-active);
    color: var(--color-text);
  }
  .forget :global(svg) {
    width: 0.75rem;
    height: 0.75rem;
  }
  .hints {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
    gap: var(--space-2) var(--space-6);
    margin: 0;
    padding-top: var(--space-4);
    border-top: 1px solid var(--color-separator);
  }
  .hints div {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
  }
  dt {
    color: var(--color-text-muted);
  }
  dd {
    margin: 0;
  }
  @keyframes rise {
    from {
      opacity: 0;
      transform: translateY(6px);
    }
  }
</style>
