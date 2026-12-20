<script lang="ts">
  import type { Settings } from "../../core/settings.svelte";
  import { settings } from "../../core/settings.svelte";
  import { locales, t } from "../../i18n/index.svelte";
  import { Monitor, Moon, Sun } from "../icons";
  import Button from "../kit/Button.svelte";
  import NumberField from "../kit/NumberField.svelte";
  import Segmented from "../kit/Segmented.svelte";
  import Select from "../kit/Select.svelte";
  import Toggle from "../kit/Toggle.svelte";
  import Row from "./Row.svelte";


  const localeOptions = $derived([
    { value: "system" as Settings["locale"], label: t("ui.settings.general.systemLanguage") },
    ...locales.map((locale) => ({ value: locale.id as Settings["locale"], label: locale.name })),
  ]);

  const themeSegments = $derived([
    { value: "system" as const, label: t("ui.settings.general.theme.system"), icon: Monitor },
    { value: "light" as const, label: t("ui.settings.general.theme.light"), icon: Sun },
    { value: "dark" as const, label: t("ui.settings.general.theme.dark"), icon: Moon },
  ]);

  const autosaveOptions = $derived([
    { value: "off" as const, label: t("ui.settings.general.autosave.off") },
    { value: "afterDelay" as const, label: t("ui.settings.general.autosave.afterDelay") },
    { value: "onFocusChange" as const, label: t("ui.settings.general.autosave.onFocusChange") },
  ]);
</script>

<Row label={t("ui.settings.general.language")} for="set-locale">
  <Select id="set-locale" bind:value={settings.value.locale} options={localeOptions} />
</Row>
<Row label={t("ui.settings.general.theme")} description={t("ui.settings.general.themeHint")}>
  <Segmented
    label={t("ui.settings.general.theme")}
    value={settings.value.appearance.theme}
    segments={themeSegments}
    onchange={(value) => (settings.value.appearance.theme = value)}
  />
</Row>
<Row label={t("ui.settings.general.zoom")} description={t("ui.settings.general.zoomHint")} for="set-zoom">
  <NumberField
    id="set-zoom"
    value={Math.round(settings.value.appearance.zoom * 100)}
    min={70}
    max={180}
    step={10}
    unit="%"
    onchange={(value) => (settings.value.appearance.zoom = value / 100)}
  />
  {#if settings.value.appearance.zoom !== 1}
    <Button size="sm" variant="ghost" onclick={() => (settings.value.appearance.zoom = 1)}>{t("ui.settings.reset")}</Button>
  {/if}
</Row>
<Row label={t("ui.settings.general.autosave")} description={t("ui.settings.general.autosaveHint")} for="set-autosave">
  <Select id="set-autosave" bind:value={settings.value.editor.autosave} options={autosaveOptions} />
  {#if settings.value.editor.autosave === "afterDelay"}
    <NumberField
      label={t("ui.settings.general.autosaveDelay")}
      value={settings.value.editor.autosaveDelay}
      min={250}
      max={60000}
      step={250}
      unit="ms"
      onchange={(value) => (settings.value.editor.autosaveDelay = value)}
    />
  {/if}
</Row>
<Row label={t("ui.settings.general.restoreSession")} description={t("ui.settings.general.restoreSessionHint")}>
  <Toggle label={t("ui.settings.general.restoreSession")} bind:checked={settings.value.workspace.restoreSession} />
</Row>
<Row label={t("ui.settings.general.recoverUnsaved")} description={t("ui.settings.general.recoverUnsavedHint")}>
  <Toggle label={t("ui.settings.general.recoverUnsaved")} bind:checked={settings.value.workspace.recoverUnsaved} />
</Row>
<Row label={t("ui.settings.general.toolbar")}>
  <Toggle label={t("ui.settings.general.toolbar")} bind:checked={settings.value.layout.toolbarVisible} />
</Row>
<Row label={t("ui.settings.general.statusBar")}>
  <Toggle label={t("ui.settings.general.statusBar")} bind:checked={settings.value.layout.statusBarVisible} />
</Row>
