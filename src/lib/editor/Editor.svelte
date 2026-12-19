<!-- Placeholder: replaced by the CodeMirror based editor. -->
<script lang="ts">
  import { documents } from "../core/documents.svelte";
</script>

<div class="editor-placeholder">{documents.active ? documents.getText(documents.active.id) : ""}</div>

<style>
  .editor-placeholder {
    white-space: pre-wrap;
    font-family: monospace;
    padding: 1rem;
    overflow: auto;
    height: 100%;
  }
</style>
