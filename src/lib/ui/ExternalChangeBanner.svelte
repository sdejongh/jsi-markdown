<script lang="ts">
  import type { Doc } from "../core/documents.svelte";
  import { documents } from "../core/documents.svelte";
  import { t } from "../i18n/index.svelte";
  import { TriangleAlert } from "./icons";
  import Button from "./kit/Button.svelte";

  let { doc }: { doc: Doc } = $props();
</script>

<div class="banner" role="alert">
  <TriangleAlert class="icon" strokeWidth={1.75} aria-hidden="true" />
  <p>
    <strong>{t("ui.external.title", { name: doc.name })}</strong>
    <span>{t("ui.external.message")}</span>
  </p>
  <div class="buttons">
    <Button size="sm" variant="secondary" onclick={() => documents.reload(doc.id, { force: true })}>
      {t("ui.external.reload")}
    </Button>
    <Button size="sm" variant="ghost" onclick={() => (doc.externallyModified = false)}>
      {t("ui.external.keep")}
    </Button>
  </div>
</div>

<style>
  .banner {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-2) var(--space-3);
    border-bottom: 1px solid var(--color-separator);
    background: var(--color-warning-subtle);
    font-size: var(--font-size-md);
    flex: none;
  }
  .banner :global(.icon) {
    width: var(--size-icon);
    height: var(--size-icon);
    flex: none;
    color: var(--color-warning);
  }
  p {
    flex: 1;
    min-width: 0;
    margin: 0;
  }
  strong {
    font-weight: 600;
    margin-right: var(--space-1);
  }
  span {
    color: var(--color-text-muted);
  }
  .buttons {
    display: flex;
    gap: var(--space-1);
    flex: none;
  }
</style>
