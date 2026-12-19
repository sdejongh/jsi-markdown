<script lang="ts">
  import { settings } from "../../core/settings.svelte";
  import { t } from "../../i18n/index.svelte";
  import { renderThemes } from "../../themes";
  import Select from "../kit/Select.svelte";
  import Toggle from "../kit/Toggle.svelte";
  import PdfSetup from "../export/PdfSetup.svelte";
  import Row from "./Row.svelte";

  const themeOptions = $derived([
    { value: "", label: t("ui.settings.export.sameAsPreview") },
    ...renderThemes.map((theme) => ({ value: theme.id, label: theme.name })),
  ]);
</script>

<Row label={t("ui.settings.export.theme")} description={t("ui.settings.export.themeHint")} for="set-export-theme">
  <Select
    id="set-export-theme"
    value={settings.value.export.theme ?? ""}
    options={themeOptions}
    onchange={(value) => (settings.value.export.theme = value || null)}
  />
</Row>
<Row label={t("ui.settings.export.embedImages")} description={t("ui.settings.export.embedImagesHint")}>
  <Toggle label={t("ui.settings.export.embedImages")} bind:checked={settings.value.export.embedImages} />
</Row>
<Row label={t("ui.settings.export.pdf")} description={t("ui.settings.export.pdfHint")} stacked>
  <PdfSetup bind:options={settings.value.export.pdf} />
</Row>
