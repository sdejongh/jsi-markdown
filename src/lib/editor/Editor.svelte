<!--
  The editor surface: mounts the single CodeMirror view owned by the editor
  controller and feeds it the active document, the settings and the locale.
-->
<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { registerFileDropTarget } from "../core/file-drop";
  import { createImageDropTarget } from "./image-drop";
  import { documents } from "../core/documents.svelte";
  import { on } from "../core/events";
  import { settings } from "../core/settings.svelte";
  import { uiState } from "../core/ui-state.svelte";
  import { editor } from "./controller";
  import type { EditorConfig } from "./extensions";
  import { buildLiveThemeCss, LIVE_THEME_CLASS } from "./live/theme-bridge";
  import { translatedPhrases } from "./phrases";

  let host: HTMLDivElement;
  let mounted = $state(false);

  const config = $derived.by<EditorConfig>(() => {
    const e = settings.value.editor;
    return {
      fontFamily: e.fontFamily,
      fontSize: Math.round(e.fontSize * settings.value.appearance.contentZoom * 10) / 10,
      lineHeight: e.lineHeight,
      tabSize: e.tabSize,
      insertSpaces: e.insertSpaces,
      wordWrap: e.wordWrap,
      lineNumbers: e.lineNumbers,
      highlightActiveLine: e.highlightActiveLine,
      autoCloseBrackets: e.autoCloseBrackets,
      spellcheck: e.spellcheck,
      maxLineWidth: e.maxLineWidth,
      viewMode: settings.value.layout.viewMode,
      math: settings.value.markdown.math,
      mermaid: settings.value.markdown.mermaid,
      phrases: translatedPhrases(),
    };
  });

  const viewMode = $derived(settings.value.layout.viewMode);
  const hasDocument = $derived(documents.activeId !== null);

  onMount(() => {
    editor.config = untrack(() => config);
    editor.activate(untrack(() => documents.activeId));
    editor.attach(host);
    mounted = true;

    // Re-measure whenever the editor is shown again or resized (split ratio, sidebar...).
    const observer = new ResizeObserver(() => editor.view?.requestMeasure());
    observer.observe(host);

    const offFileDrop = registerFileDropTarget(createImageDropTarget(() => editor.view));

    const offPreviewScroll = on("preview:scroll", ({ docId, line }) => {
      if (!settings.value.preview.scrollSync || settings.value.layout.viewMode !== "split") return;
      if (docId !== editor.activeId) return;
      editor.scrollToLine(line);
    });

    return () => {
      offFileDrop();
      offPreviewScroll();
      observer.disconnect();
      mounted = false;
      editor.detach();
    };
  });

  // Swap the document shown in the view.
  $effect(() => {
    const id = documents.activeId;
    if (!mounted) return;
    untrack(() => editor.activate(id));
  });

  // Settings, view mode and locale.
  $effect(() => {
    const next = config;
    if (!mounted) return;
    untrack(() => editor.setConfig(next));
  });

  // Live mode follows the render theme of the preview (see live/theme-bridge.ts).
  let liveStyle: HTMLStyleElement | null = null;
  onMount(() => () => liveStyle?.remove());

  $effect(() => {
    if (viewMode !== "live") return;
    const theme = settings.value.preview.theme;
    const custom = settings.value.preview.customCss;
    let cancelled = false;
    Promise.all([import("../markdown"), import("../themes")])
      .then(async ([markdown, themes]) => {
        const [base, themeCss] = await Promise.all([markdown.getBaseCss(), themes.loadThemeCss(theme)]);
        if (cancelled) return;
        if (!liveStyle) {
          liveStyle = document.createElement("style");
          document.head.append(liveStyle);
        }
        // textContent: user CSS can never break out of the element.
        liveStyle.textContent = buildLiveThemeCss(base, themeCss, custom);
        editor.view?.requestMeasure();
      })
      .catch((error) => console.error("[editor] cannot load the live theme", error));
    return () => {
      cancelled = true;
    };
  });

  // The view may have been hidden (preview mode): measure again when it comes back.
  $effect(() => {
    if (viewMode === "preview" || !mounted) return;
    untrack(() => editor.view?.requestMeasure());
  });
</script>

<div
  class={["editor", viewMode === "live" && LIVE_THEME_CLASS]}
  class:empty={!hasDocument}
  bind:this={host}
  data-view-mode={viewMode}
  data-scheme={uiState.resolvedTheme}
></div>

<style>
  .editor {
    position: relative;
    height: 100%;
    min-height: 0;
    min-width: 0;
    overflow: hidden;
    background: var(--editor-bg);
  }

  .editor.empty :global(.cm-editor) {
    visibility: hidden;
  }
</style>
