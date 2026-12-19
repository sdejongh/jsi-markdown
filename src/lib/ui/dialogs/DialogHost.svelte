<script lang="ts">
  import { dialogStore } from "../dialog-store.svelte";
  import AskDialog from "./AskDialog.svelte";
  import PromptDialog from "./PromptDialog.svelte";
  import Toasts from "./Toasts.svelte";

  const current = $derived(dialogStore.current);
</script>

{#if current}
  {#key current.id}
    {#if current.type === "ask"}
      <AskDialog options={current.options} onresolve={(value) => dialogStore.settle(current.id, value)} />
    {:else}
      <PromptDialog options={current.options} onresolve={(value) => dialogStore.settle(current.id, value)} />
    {/if}
  {/key}
{/if}

<Toasts />
