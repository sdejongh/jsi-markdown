<script lang="ts">
  import { uiState } from "../../core/ui-state.svelte";
  import { t } from "../../i18n/index.svelte";
  import Button from "../kit/Button.svelte";
  import Modal from "../kit/Modal.svelte";
  import { runCommand } from "../shortcuts";
  import AboutSection from "./AboutSection.svelte";
</script>

<Modal size="sm" label={t("ui.about.title")} onclose={() => uiState.closeModal()}>
  <div class="body">
    <AboutSection />
  </div>
  <div class="footer">
    <Button variant="ghost" onclick={() => runCommand("app.keybindings")}>{t("ui.about.shortcuts")}</Button>
    <Button variant="primary" data-autofocus="" onclick={() => uiState.closeModal()}>{t("ui.dialog.close")}</Button>
  </div>
</Modal>

<style>
  .body {
    padding: var(--space-4) var(--space-6) 0;
  }
  .footer {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-6) var(--space-6);
  }
</style>
