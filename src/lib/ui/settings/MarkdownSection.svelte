<script lang="ts">
  import { settings, type Settings } from "../../core/settings.svelte";
  import { t } from "../../i18n/index.svelte";
  import Toggle from "../kit/Toggle.svelte";
  import Row from "./Row.svelte";

  const keys: (keyof Settings["markdown"])[] = [
    "math",
    "mermaid",
    "callouts",
    "footnotes",
    "emoji",
    "toc",
    "linkify",
    "typographer",
    "breaks",
  ];
</script>

<p class="intro">{t("ui.settings.markdown.intro")}</p>
{#each keys as key (key)}
  <Row label={t(`ui.settings.markdown.${key}`)} description={t(`ui.settings.markdown.${key}Hint`)}>
    <Toggle label={t(`ui.settings.markdown.${key}`)} bind:checked={settings.value.markdown[key]} />
  </Row>
{/each}

<style>
  .intro {
    margin: 0 0 var(--space-2);
    color: var(--color-text-muted);
  }
</style>
