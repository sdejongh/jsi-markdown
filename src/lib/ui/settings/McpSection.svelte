<script lang="ts">
  import { notify } from "../../core/dialogs";
  import { settings } from "../../core/settings.svelte";
  import { t } from "../../i18n/index.svelte";
  import { mcpClientSnippets, mcpStatus, regenerateMcpToken } from "../../mcp";
  import { Copy, Eye, EyeOff, RefreshCw } from "../icons";
  import IconButton from "../kit/IconButton.svelte";
  import NumberField from "../kit/NumberField.svelte";
  import Toggle from "../kit/Toggle.svelte";
  import { copyText } from "../shortcuts";
  import Row from "./Row.svelte";

  const status = $derived(mcpStatus());
  const snippets = $derived(mcpClientSnippets());
  const enabled = $derived(settings.value.mcp.enabled);
  const mcpState = $derived(!enabled ? "off" : status.error ? "error" : status.running ? "on" : "starting");
  let showToken = $state(false);

  async function copy(text: string, what: string) {
    if (await copyText(text)) notify("success", t("ui.mcp.copied", { what }));
  }
</script>

<div class="intro">
  <p>{t("ui.mcp.intro")}</p>
  <ul>
    <li>{t("ui.mcp.can.read")}</li>
    <li>{t("ui.mcp.can.edit")}</li>
    <li>{t("ui.mcp.can.commands")}</li>
  </ul>
  <p class="safety">{t("ui.mcp.safety")}</p>
</div>

<Row label={t("ui.mcp.enable")} description={t("ui.mcp.enableHint")}>
  <Toggle label={t("ui.mcp.enable")} bind:checked={settings.value.mcp.enabled} />
</Row>

<Row label={t("ui.mcp.status")}>
  <span class="status {mcpState}" aria-live="polite">
    <span class="led" aria-hidden="true"></span>
    {#if mcpState === "on"}
      {t("ui.mcp.state.on")}
      {#if status.url}<code>{status.url}</code>{/if}
    {:else if mcpState === "error"}
      {t("ui.mcp.state.error", { error: status.error ?? "" })}
    {:else if mcpState === "starting"}
      {t("ui.mcp.state.starting")}
    {:else}
      {t("ui.mcp.state.off")}
    {/if}
  </span>
</Row>

<Row label={t("ui.mcp.port")} description={t("ui.mcp.portHint")} for="set-mcp-port">
  <NumberField
    id="set-mcp-port"
    value={settings.value.mcp.port}
    min={1024}
    max={65535}
    width="6rem"
    onchange={(value) => (settings.value.mcp.port = value)}
  />
</Row>

<Row label={t("ui.mcp.token")} description={t("ui.mcp.tokenHint")} stacked>
  <div class="token">
    <input
      class="token-value"
      type={showToken || !settings.value.mcp.token ? "text" : "password"}
      readonly
      value={settings.value.mcp.token || t("ui.mcp.tokenNone")}
      aria-label={t("ui.mcp.token")}
    />
    <IconButton
      icon={showToken ? EyeOff : Eye}
      size="sm"
      label={showToken ? t("ui.mcp.hideToken") : t("ui.mcp.showToken")}
      onclick={() => (showToken = !showToken)}
    />
    <IconButton
      icon={Copy}
      size="sm"
      label={t("ui.mcp.copyToken")}
      disabled={!settings.value.mcp.token}
      onclick={() => copy(settings.value.mcp.token, t("ui.mcp.token"))}
    />
    <IconButton icon={RefreshCw} size="sm" label={t("ui.mcp.regenerate")} onclick={() => regenerateMcpToken()} />
  </div>
</Row>

<Row label={t("ui.mcp.clients")} description={t("ui.mcp.clientsHint")} stacked>
  {#if snippets.length}
    <div class="snippets">
      {#each snippets as snippet (snippet.client)}
        <div class="snippet">
          <div class="snippet-header">
            <span class="client">{snippet.client}</span>
            <span class="hint">{t(snippet.hint)}</span>
            <IconButton icon={Copy} size="sm" label={t("ui.mcp.copySnippet", { client: snippet.client })} onclick={() => copy(snippet.code, snippet.client)} />
          </div>
          <pre class={snippet.language}><code>{showToken ? snippet.code : snippet.code.replaceAll(settings.value.mcp.token || "\u0000", "••••••••")}</code></pre>
        </div>
      {/each}
    </div>
  {:else}
    <p class="muted">{enabled ? t("ui.mcp.noSnippets") : t("ui.mcp.enableForSnippets")}</p>
  {/if}
</Row>

<style>
  .intro {
    margin-bottom: var(--space-2);
    padding: var(--space-3) var(--space-4);
    border-radius: var(--radius-lg);
    background: var(--color-bg-subtle);
    border: 1px solid var(--color-border);
  }
  .intro p {
    margin: 0;
  }
  .intro ul {
    margin: var(--space-2) 0;
    padding-left: 1.25rem;
    color: var(--color-text-muted);
  }
  .intro li + li {
    margin-top: 2px;
  }
  .safety {
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }
  .status {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    color: var(--color-text-muted);
  }
  .status code {
    font-family: var(--font-mono);
    font-size: var(--font-size-sm);
    color: var(--color-text);
  }
  .led {
    width: 0.5rem;
    height: 0.5rem;
    border-radius: 50%;
    background: var(--color-text-disabled);
  }
  .on .led {
    background: var(--color-success);
    box-shadow: 0 0 0 3px var(--color-success-subtle);
  }
  .starting .led {
    background: var(--color-warning);
  }
  .error {
    color: var(--color-danger);
  }
  .error .led {
    background: var(--color-danger);
  }
  .token {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 2px;
  }
  .token-value {
    flex: 1;
    min-width: 0;
    height: var(--size-control);
    margin-right: var(--space-1);
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border-strong);
    border-radius: var(--radius-md);
    background: var(--color-bg-subtle);
    font-family: var(--font-mono);
    font-size: var(--font-size-sm);
  }
  .snippets {
    display: grid;
    gap: var(--space-3);
  }
  .snippet {
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    overflow: hidden;
  }
  .snippet-header {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-1) var(--space-1) var(--space-3);
    border-bottom: 1px solid var(--color-separator);
    background: var(--color-bg-subtle);
  }
  .client {
    font-weight: 500;
  }
  .hint {
    flex: 1;
    min-width: 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  pre {
    margin: 0;
    padding: var(--space-3);
    overflow-x: auto;
    background: var(--color-bg);
    font-family: var(--font-mono);
    font-size: var(--font-size-sm);
    line-height: 1.5;
  }
  .muted {
    margin: 0;
    color: var(--color-text-muted);
  }
</style>
