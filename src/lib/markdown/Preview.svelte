<!--
  Live preview of the active document. No props.
  See `./index.ts` for the DOM vocabulary of the rendered output.
-->
<script lang="ts">
  import morphdom from "morphdom";
  import { onMount, untrack } from "svelte";
  import { editorBridge } from "../core/editor-bridge";
  import { documents } from "../core/documents.svelte";
  import { emit, on } from "../core/events";
  import { dirname, isMarkdownPath, resolvePath } from "../core/paths";
  import { settings } from "../core/settings.svelte";
  import { uiState } from "../core/ui-state.svelte";
  import { t } from "../i18n/index.svelte";
  import { platform } from "../platform";
  import { loadThemeCss, themeBackground } from "../themes";
  import { enhance, getBaseCss, optionsFromSettings, renderMarkdown } from "./index";
  import { scopeCss } from "./scope-css";
  import {
    collectAnchors,
    lineAt,
    lineElement,
    positionAt,
    topOfLine,
    topOfPosition,
    type LineAnchor,
    type ScrollPosition,
  } from "./scroll-map";

  const SCOPE = ".jsi-preview";

  let root = $state<HTMLDivElement>();
  let article = $state<HTMLElement>();
  let styleEl: HTMLStyleElement | null = null;

  const doc = $derived(documents.active);
  const scheme = $derived(uiState.resolvedTheme);
  const background = $derived(themeBackground(settings.value.preview.theme, scheme));

  // --- Styles: base CSS, then the theme, then the (scoped) custom CSS ---------------------------
  onMount(() => {
    styleEl = document.createElement("style");
    root?.prepend(styleEl);
    return () => styleEl?.remove();
  });

  $effect(() => {
    const theme = settings.value.preview.theme;
    const custom = settings.value.preview.customCss;
    let cancelled = false;
    Promise.all([getBaseCss(), loadThemeCss(theme)])
      .then(([base, themeCss]) => {
        if (cancelled || !styleEl) return;
        // textContent: user CSS can never break out of the element.
        styleEl.textContent = `${base}\n${themeCss}\n${scopeCss(custom, SCOPE)}`;
      })
      .catch((error) => console.error("[preview] cannot load styles", error));
    return () => {
      cancelled = true;
    };
  });

  // --- Rendering -----------------------------------------------------------------------------
  let seq = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let frame = 0;
  let lastRenderMs = 0;
  let renderedDocId: string | null = null;
  let anchors: LineAnchor[] | null = null;
  let muteScroll = false;
  /** Where each document was left, relative to a source line: pixels alone do not survive a re-render. */
  const savedScroll = new Map<string, ScrollPosition>();
  /** A `preview:reveal` received before its document was rendered. */
  let pendingReveal: { docId: string; line: number } | null = null;
  /** `seq` of the render whose diagrams are still being drawn (0: none). */
  let enhancingSeq = 0;
  /** The last programmatic scroll made while they were: its target moves when they come in. */
  let unsettled: { docId: string; top: number; aim: () => void } | null = null;

  function makeResolver(docPath: string | null) {
    const dir = docPath ? dirname(docPath) : null;
    return (url: string, kind: "image" | "link"): string => {
      if (kind !== "image" || !dir) return url;
      // Two or more letters before the colon: a URL scheme (`C:/img.png` is a Windows path).
      if (/^[a-z][a-z0-9+.-]+:/i.test(url) || url.startsWith("//") || url.startsWith("#")) return url;
      let relative = url.replace(/[?#].*$/, "");
      try {
        relative = decodeURIComponent(relative);
      } catch {
        /* keep the raw path */
      }
      return platform().fileUrl(resolvePath(dir, relative));
    };
  }

  async function renderNow(
    docId: string,
    docPath: string | null,
    options: ReturnType<typeof optionsFromSettings>,
    theme: "light" | "dark",
  ): Promise<void> {
    const mySeq = ++seq;
    const started = performance.now();
    let result;
    try {
      result = await renderMarkdown(documents.getText(docId), {
        ...options,
        sourceMap: true,
        resolveUrl: makeResolver(docPath),
      });
    } catch (error) {
      console.error("[preview] render failed", error);
      return;
    }
    if (mySeq !== seq || !article || documents.activeId !== docId) return; // stale

    muteScroll = true;
    const first = renderedDocId !== docId;
    // The article still shows the document we are leaving: remember where it was left.
    if (first && renderedDocId && root) {
      savedScroll.set(renderedDocId, positionAt(collectAnchors(article, root), root.scrollTop));
    }
    morphdom(article, `<article>${result.html}</article>`, {
      childrenOnly: true,
      onBeforeElUpdated(from, to) {
        // Keep diagrams that are already rendered and unchanged.
        if (
          from.classList.contains("mermaid-diagram") &&
          from.getAttribute("data-rendered") &&
          from.getAttribute("data-source") === to.getAttribute("data-source")
        ) {
          const line = to.getAttribute("data-line");
          if (line !== null) from.setAttribute("data-line", line); // the diagram may have moved in the source
          return false;
        }
        return true;
      },
    });
    lastRenderMs = performance.now() - started; // parse + sanitise + DOM patch
    renderedDocId = docId;
    anchors = null;
    enhancingSeq = mySeq;
    unsettled = null;
    if (first) {
      const position = savedScroll.get(docId) ?? { line: null, offset: 0 };
      aim(docId, () => {
        if (root) root.scrollTop = topOfPosition(getAnchors(), position);
      });
    }
    // A jump requested while this document was loading wins over the restored position.
    const pending = pendingReveal?.docId === docId ? pendingReveal.line : null;
    pendingReveal = null;
    if (pending !== null) revealLine(docId, pending);
    requestAnimationFrame(() => requestAnimationFrame(() => (muteScroll = false)));

    try {
      await enhance(article, { theme });
    } finally {
      anchors = null;
      if (enhancingSeq === mySeq) {
        enhancingSeq = 0;
        // Diagrams drawn above the target have moved it: aim again, unless the user scrolled
        // or switched documents in the meantime.
        const last = takeUnsettled();
        if (last && last.docId === docId && documents.activeId === docId && root?.scrollTop === last.top) {
          last.aim();
          ignoreOwnScroll(last.top);
        }
      }
    }
  }

  function takeUnsettled(): typeof unsettled {
    const last = unsettled;
    unsettled = null;
    return last;
  }

  /** Run a programmatic scroll, and remember it while diagrams that can move its target are pending. */
  function aim(docId: string, scroll: () => void): void {
    scroll();
    unsettled = enhancingSeq && root ? { docId, top: root.scrollTop, aim: scroll } : null;
  }

  /** Scroll a 0-based source line of the rendered document to the top of the view. */
  function revealLine(docId: string, line: number): void {
    aim(docId, () => {
      if (!root || !article) return;
      // Leave 1rem above the target (it follows the UI zoom) instead of gluing it to the edge.
      const margin = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const el = lineElement(article, line);
      if (el) root.scrollTop += el.getBoundingClientRect().top - root.getBoundingClientRect().top - margin;
      else root.scrollTop = topOfLine(getAnchors(), line) - margin;
    });
  }

  $effect(() => {
    const current = doc;
    const target = article;
    if (!current || !target) return;
    const id = current.id;
    current.version; // re-render on every edit
    const path = current.path;
    const options = optionsFromSettings();
    const theme = scheme;
    const immediate = renderedDocId !== id;

    untrack(() => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      const run = () => void renderNow(id, path, options, theme);
      if (immediate) run();
      else if (lastRenderMs < 12) frame = requestAnimationFrame(run);
      else timer = setTimeout(run, Math.min(600, Math.max(30, lastRenderMs * 1.5)));
    });
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  });

  // When the article element is destroyed (no document), the next one starts from scratch.
  $effect(() => {
    if (!article) renderedDocId = null;
  });

  // --- Scroll sync ---------------------------------------------------------------------------------
  let suppress: number | null = null;
  let suppressTimer: ReturnType<typeof setTimeout> | undefined;
  let emitPending = false;

  function getAnchors(): LineAnchor[] {
    if (!anchors && article && root) anchors = collectAnchors(article, root);
    return anchors ?? [];
  }

  /** Keep the scroll event of a programmatic scroll (from position `before`) out of scroll sync. */
  function ignoreOwnScroll(before: number): void {
    if (!root || Math.abs(root.scrollTop - before) < 1) return;
    suppress = root.scrollTop;
    clearTimeout(suppressTimer);
    suppressTimer = setTimeout(() => (suppress = null), 150);
  }

  function onScroll(): void {
    if (!root || !doc) return;
    if (muteScroll || !settings.value.preview.scrollSync) return;
    if (suppress !== null) {
      const expected = suppress;
      suppress = null;
      if (Math.abs(root.scrollTop - expected) < 2) return; // echo of our own programmatic scroll
    }
    if (emitPending) return;
    emitPending = true;
    requestAnimationFrame(() => {
      emitPending = false;
      if (!root || !doc || muteScroll) return;
      emit("preview:scroll", { docId: doc.id, line: lineAt(getAnchors(), root.scrollTop) });
    });
  }

  onMount(() => {
    const off = on("editor:scroll", ({ docId, line }) => {
      if (!root || !doc || docId !== doc.id || !settings.value.preview.scrollSync) return;
      const before = root.scrollTop;
      root.scrollTop = topOfLine(getAnchors(), line);
      ignoreOwnScroll(before);
    });
    // An explicit jump (outline panel, search result, MCP). Only in reading mode: in the other
    // modes the editor is visible and moves itself, and the preview follows it through scroll sync.
    const offReveal = on("preview:reveal", ({ docId, line }) => {
      pendingReveal = null;
      if (!doc || docId !== doc.id || settings.value.layout.viewMode !== "preview") return;
      // A document that was just opened or activated is not rendered yet: `renderNow` applies it.
      if (renderedDocId !== docId) pendingReveal = { docId, line };
      else revealLine(docId, line);
    });
    return () => {
      off();
      offReveal();
      clearTimeout(suppressTimer);
    };
  });

  // Layout changes (images, diagrams, resizes) invalidate the scroll anchors.
  $effect(() => {
    if (!article) return;
    const observer = new ResizeObserver(() => (anchors = null));
    observer.observe(article);
    return () => observer.disconnect();
  });

  // --- Interactions ------------------------------------------------------------------------------------
  function scrollToAnchor(id: string): void {
    if (!root || !article) return;
    for (const el of article.querySelectorAll<HTMLElement>("[id]")) {
      if (el.id === id) {
        root.scrollTop += el.getBoundingClientRect().top - root.getBoundingClientRect().top;
        return;
      }
    }
  }

  function openLink(href: string): void {
    if (href.startsWith("#")) {
      let id = href.slice(1);
      try {
        id = decodeURIComponent(id);
      } catch {
        /* keep raw */
      }
      scrollToAnchor(id);
      return;
    }
    if (/^(?:https?:|mailto:|tel:)/i.test(href)) {
      platform().openExternal(href).catch((error) => console.error("[preview] cannot open link", error));
      return;
    }
    if (/^[a-z][a-z0-9+.-]+:/i.test(href) || href.startsWith("//") || !doc?.path) return;
    let relative = href.replace(/[?#].*$/, "");
    try {
      relative = decodeURIComponent(relative);
    } catch {
      /* keep raw */
    }
    if (!relative) return;
    const target = resolvePath(dirname(doc.path), relative);
    if (isMarkdownPath(target)) void documents.open(target);
  }

  function toggleTask(input: HTMLInputElement): void {
    const current = doc;
    const item = input.closest<HTMLElement>("li[data-line]");
    if (!current || !item) return;
    const text = documents.getText(current.id);
    let offset = 0;
    for (let i = 0; i < Number(item.dataset.line); i++) {
      const nl = text.indexOf("\n", offset);
      if (nl < 0) return;
      offset = nl + 1;
    }
    const end = text.indexOf("\n", offset);
    const lineText = text.slice(offset, end < 0 ? undefined : end);
    const match = /^((?:[ \t]*>)*[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+\[)([ xX])\]/.exec(lineText);
    if (!match) return;
    const pos = offset + match[1].length;
    const insert = match[2] === " " ? "x" : " ";
    const bridge = editorBridge();
    if (bridge) bridge.applyEdits(current.id, [{ from: pos, to: pos + 1, insert }]);
    else documents.setText(current.id, text.slice(0, pos) + insert + text.slice(pos + 1));
  }

  function onClick(event: MouseEvent): void {
    const target = event.target as Element | null;
    if (!target) return;
    if (target instanceof HTMLInputElement && target.type === "checkbox") {
      event.preventDefault();
      toggleTask(target);
      return;
    }
    const link = target.closest("a");
    if (link && article?.contains(link)) {
      event.preventDefault(); // nothing ever navigates the webview
      const href = link.getAttribute("href");
      if (href) openLink(href);
    }
  }

  function onAuxClick(event: MouseEvent): void {
    if ((event.target as Element | null)?.closest("a")) event.preventDefault();
  }

  function onDblClick(event: MouseEvent): void {
    const target = event.target as Element | null;
    if (!target || target.closest("a")) return;
    const block = target.closest<HTMLElement>("[data-line]");
    if (block) editorBridge()?.revealLine(Number(block.dataset.line) + 1);
  }
</script>

<div
  class="jsi-preview"
  bind:this={root}
  onscroll={onScroll}
  style:background
>
  {#if doc}
    <!-- Content is patched in by morphdom: keep this element free of Svelte children. -->
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
    <article
      class="markdown-body"
      data-scheme={scheme}
      style:font-size="{Math.round(settings.value.preview.fontSize * settings.value.appearance.contentZoom * 10) / 10}px"
      bind:this={article}
      onclick={onClick}
      onauxclick={onAuxClick}
      ondblclick={onDblClick}
    ></article>
  {:else}
    <div class="empty" role="status">
      <p class="empty-title">{t("markdown.empty.title")}</p>
      <p class="empty-hint">{t("markdown.empty.hint")}</p>
    </div>
  {/if}
</div>

<style>
  .jsi-preview {
    box-sizing: border-box;
    width: 100%;
    height: 100%;
    overflow: auto;
    /* Contains `position: fixed` descendants: user content cannot cover the application. */
    contain: layout paint;
    overscroll-behavior: contain;
  }
  .empty {
    display: grid;
    place-content: center;
    height: 100%;
    padding: 2rem;
    text-align: center;
    color: var(--text-muted, #6b7280);
  }
  .empty-title {
    margin: 0 0 0.375rem;
    font-size: 1rem;
    font-weight: 600;
    color: var(--text, inherit);
  }
  .empty-hint {
    margin: 0;
    font-size: 0.875rem;
  }
</style>
