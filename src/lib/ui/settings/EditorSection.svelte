<script lang="ts">
  import { sanitizeImageFolder } from "../../core/image-import";
  import { settings } from "../../core/settings.svelte";
  import { t } from "../../i18n/index.svelte";
  import NumberField from "../kit/NumberField.svelte";
  import Select from "../kit/Select.svelte";
  import TextField from "../kit/TextField.svelte";
  import Toggle from "../kit/Toggle.svelte";
  import Row from "./Row.svelte";

  const toggles = [
    ["wordWrap", "ui.settings.editor.wordWrap", "ui.settings.editor.wordWrapHint"],
    ["lineNumbers", "ui.settings.editor.lineNumbers", null],
    ["highlightActiveLine", "ui.settings.editor.highlightActiveLine", null],
    ["autoCloseBrackets", "ui.settings.editor.autoCloseBrackets", "ui.settings.editor.autoCloseBracketsHint"],
    ["spellcheck", "ui.settings.editor.spellcheck", "ui.settings.editor.spellcheckHint"],
  ] as const;

  let fontFamily = $state(settings.value.editor.fontFamily);
  let imageFolder = $state(settings.value.editor.imageFolder);

  const imageDropOptions = $derived(
    (["ask", "link", "copy"] as const).map((value) => ({ value, label: t(`ui.settings.editor.imageDrop.${value}`) })),
  );
</script>

<Row label={t("ui.settings.editor.fontFamily")} description={t("ui.settings.editor.fontFamilyHint")} for="set-font">
  <TextField
    id="set-font"
    bind:value={fontFamily}
    placeholder={t("ui.settings.editor.fontFamilyPlaceholder")}
    style="width: 14rem"
    onchange={() => (settings.value.editor.fontFamily = fontFamily.trim())}
  />
</Row>
<Row label={t("ui.settings.editor.fontSize")} for="set-font-size">
  <NumberField
    id="set-font-size"
    value={settings.value.editor.fontSize}
    min={9}
    max={32}
    unit="px"
    onchange={(value) => (settings.value.editor.fontSize = value)}
  />
</Row>
<Row label={t("ui.settings.editor.lineHeight")} for="set-line-height">
  <NumberField
    id="set-line-height"
    value={settings.value.editor.lineHeight}
    min={1}
    max={2.5}
    step={0.1}
    onchange={(value) => (settings.value.editor.lineHeight = value)}
  />
</Row>
<Row label={t("ui.settings.editor.tabSize")} for="set-tab-size">
  <Select
    id="set-tab-size"
    bind:value={settings.value.editor.tabSize}
    options={[2, 3, 4, 8].map((value) => ({ value, label: String(value) }))}
  />
</Row>
<Row label={t("ui.settings.editor.insertSpaces")}>
  <Toggle label={t("ui.settings.editor.insertSpaces")} bind:checked={settings.value.editor.insertSpaces} />
</Row>
<Row label={t("ui.settings.editor.maxLineWidth")} description={t("ui.settings.editor.maxLineWidthHint")} for="set-width">
  <NumberField
    id="set-width"
    value={settings.value.editor.maxLineWidth}
    min={0}
    max={240}
    step={10}
    unit={t("ui.settings.editor.chars")}
    onchange={(value) => (settings.value.editor.maxLineWidth = value)}
  />
</Row>
{#each toggles as [key, label, hint] (key)}
  <Row label={t(label)} description={hint ? t(hint) : undefined}>
    <Toggle label={t(label)} bind:checked={settings.value.editor[key]} />
  </Row>
{/each}
<Row label={t("ui.settings.editor.imageDrop")} description={t("ui.settings.editor.imageDropHint")} for="set-image-drop">
  <Select id="set-image-drop" bind:value={settings.value.editor.imageDrop} options={imageDropOptions} />
</Row>
<Row label={t("ui.settings.editor.imageFolder")} description={t("ui.settings.editor.imageFolderHint")} for="set-image-folder">
  <TextField
    id="set-image-folder"
    bind:value={imageFolder}
    placeholder="assets"
    style="width: 14rem"
    onchange={() => (imageFolder = settings.value.editor.imageFolder = sanitizeImageFolder(imageFolder))}
  />
</Row>
