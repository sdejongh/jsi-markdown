<script lang="ts">
  import type { PdfOptions } from "../../core/types";
  import { t } from "../../i18n/index.svelte";
  import NumberField from "../kit/NumberField.svelte";
  import Segmented from "../kit/Segmented.svelte";
  import Select from "../kit/Select.svelte";
  import Toggle from "../kit/Toggle.svelte";

  /** PDF page setup editor (page size, orientation, margins, backgrounds). Mutates `options` in place. */
  let { options = $bindable() }: { options: PdfOptions } = $props();

  const sizes: PdfOptions["pageSize"][] = ["A4", "A5", "A3", "Letter", "Legal"];
  const margins = [
    ["marginTop", "ui.pdf.marginTop"],
    ["marginRight", "ui.pdf.marginRight"],
    ["marginBottom", "ui.pdf.marginBottom"],
    ["marginLeft", "ui.pdf.marginLeft"],
  ] as const;
</script>

<div class="pdf">
  <div class="line">
    <label for="pdf-size">{t("ui.pdf.pageSize")}</label>
    <Select id="pdf-size" size="sm" bind:value={options.pageSize} options={sizes.map((size) => ({ value: size, label: size }))} />
  </div>
  <div class="line">
    <span>{t("ui.pdf.orientation")}</span>
    <Segmented
      size="sm"
      label={t("ui.pdf.orientation")}
      value={options.landscape ? "landscape" : "portrait"}
      segments={[
        { value: "portrait", label: t("ui.pdf.portrait") },
        { value: "landscape", label: t("ui.pdf.landscape") },
      ]}
      onchange={(value) => (options.landscape = value === "landscape")}
    />
  </div>
  <div class="line margins">
    <span>{t("ui.pdf.margins")}</span>
    <div class="grid">
      {#each margins as [key, label] (key)}
        <label>
          <span class="small">{t(label)}</span>
          <NumberField value={options[key]} min={0} max={80} unit="mm" width="3.75rem" onchange={(value) => (options[key] = value)} />
        </label>
      {/each}
    </div>
  </div>
  <div class="line">
    <span>{t("ui.pdf.background")}</span>
    <Toggle label={t("ui.pdf.background")} bind:checked={options.printBackground} />
  </div>
</div>

<style>
  .pdf {
    display: grid;
    gap: var(--space-3);
    padding: var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    background: var(--color-bg-subtle);
  }
  .line {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
  }
  .margins {
    align-items: flex-start;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(2, auto);
    gap: var(--space-2) var(--space-4);
  }
  .grid label {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-2);
  }
  .small {
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }
</style>
