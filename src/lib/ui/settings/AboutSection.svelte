<script lang="ts">
  import { APP_COPYRIGHT, APP_LICENSE, APP_NAME, APP_REPOSITORY } from "../../core/app-meta";
  import type { AppInfo } from "../../core/types";
  import { t } from "../../i18n/index.svelte";
  import { platform } from "../../platform";

  let info = $state<AppInfo | null>(null);
  platform()
    .appInfo()
    .then((value) => (info = value))
    .catch(() => (info = null));

  const platformNames: Record<AppInfo["platform"], string> = {
    linux: "Linux",
    windows: "Windows",
    macos: "macOS",
    browser: "Browser",
  };
</script>

<div class="about">
  <div class="logo" aria-hidden="true">
    <svg viewBox="0 0 32 32"><rect x="2" y="6" width="28" height="20" rx="4" /><path d="M8 21V11l4 5 4-5v10M21 11v10m0 0-3-3m3 3 3-3" /></svg>
  </div>
  <h4>{APP_NAME}</h4>
  <p class="tagline">{t("ui.welcome.tagline")}</p>
  <dl>
    <dt>{t("ui.about.version")}</dt>
    <dd>{info?.version ?? "—"}</dd>
    <dt>{t("ui.about.platform")}</dt>
    <dd>{info ? platformNames[info.platform] : "—"}</dd>
    <dt>{t("ui.about.mode")}</dt>
    <dd>{info?.portable ? t("ui.about.portable") : t("ui.about.installed")}</dd>
    {#if info?.tauriVersion}
      <dt>Tauri</dt>
      <dd>{info.tauriVersion}</dd>
    {/if}
    {#if info?.webviewVersion}
      <dt>{t("ui.about.webview")}</dt>
      <dd>{info.webviewVersion}</dd>
    {/if}
    <dt>{t("ui.about.license")}</dt>
    <dd>{APP_LICENSE}</dd>
    <dt>{t("ui.about.source")}</dt>
    <dd>
      <a
        href={APP_REPOSITORY}
        onclick={(event) => {
          event.preventDefault();
          void platform().openExternal(APP_REPOSITORY);
        }}>{APP_REPOSITORY.replace("https://", "")}</a
      >
    </dd>
  </dl>
  <p class="copyright">{APP_COPYRIGHT}</p>
</div>

<style>
  .about {
    padding: var(--space-4) 0;
  }
  .logo svg {
    width: 3rem;
    height: 3rem;
    fill: none;
    stroke: var(--color-accent);
    stroke-width: 1.6;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  h4 {
    margin: var(--space-2) 0 var(--space-1);
    font-size: 1.25rem;
    font-weight: 600;
  }
  .tagline {
    margin: 0 0 var(--space-6);
    color: var(--color-text-muted);
  }
  dl {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: var(--space-2) var(--space-6);
    margin: 0;
  }
  dt {
    color: var(--color-text-muted);
  }
  dd {
    margin: 0;
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }
  a {
    color: var(--color-accent);
    text-decoration: none;
  }
  a:hover {
    text-decoration: underline;
  }
  .copyright {
    margin: var(--space-6) 0 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-md);
  }
</style>
