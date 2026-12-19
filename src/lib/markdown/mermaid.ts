/**
 * Mermaid post-processing. Mermaid (v13, DOM-free, returns an SVG string) is imported
 * dynamically only when a document contains diagram placeholders. Rendered SVG is cached
 * by source hash + theme, so unchanged diagrams are never rendered twice, and sanitised
 * before it touches the DOM.
 */
import { t } from "../i18n/index.svelte";
import { sanitizeSvg } from "./sanitize";

type Theme = "light" | "dark";
type MermaidModule = typeof import("mermaid");

let mermaidModule: Promise<MermaidModule["default"]> | null = null;

/** Replaceable for tests: the function that turns a diagram source into an SVG string. */
export const mermaidBackend = {
  async render(id: string, source: string, theme: Theme): Promise<string> {
    mermaidModule ??= import("mermaid").then((m) => m.default);
    const mermaid = await mermaidModule;
    const result = await mermaid.render(id, source, {
      config: { securityLevel: "strict", theme: theme === "dark" ? "dark" : "default", startOnLoad: false },
    });
    return result.svg;
  },
};

/** cyrb53: a fast 53-bit string hash. */
export function hashSource(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

const svgCache = new Map<string, string>();
const MAX_CACHE = 80;
let counter = 0;

export function clearMermaidCache(): void {
  svgCache.clear();
}

export function mermaidCacheSize(): number {
  return svgCache.size;
}

/** SVG for a diagram source (cached). Throws on invalid diagrams. */
export async function renderDiagram(source: string, theme: Theme): Promise<string> {
  const key = `${theme}:${source.length}:${hashSource(source)}`;
  const hit = svgCache.get(key);
  if (hit !== undefined) {
    svgCache.delete(key); // refresh LRU position
    svgCache.set(key, hit);
    return hit;
  }
  const svg = sanitizeSvg(await mermaidBackend.render(`jsi-mermaid-${++counter}`, source, theme));
  if (svgCache.size >= MAX_CACHE) svgCache.delete(svgCache.keys().next().value as string);
  svgCache.set(key, svg);
  return svg;
}

function showError(el: HTMLElement, error: unknown): void {
  const box = el.ownerDocument.createElement("div");
  box.className = "mermaid-error";
  const title = el.ownerDocument.createElement("strong");
  title.textContent = t("markdown.mermaid.error");
  const message = el.ownerDocument.createElement("pre");
  message.textContent = error instanceof Error ? error.message : String(error);
  box.append(title, message);
  el.replaceChildren(box);
  el.dataset.rendered = "error";
  el.dataset.theme = "";
}

/** Render every pending (or theme-stale) diagram under `root`. Never throws. */
export async function enhanceMermaid(root: HTMLElement, theme: Theme): Promise<void> {
  const nodes = Array.from(root.querySelectorAll<HTMLElement>(".mermaid-diagram[data-source]")).filter(
    (el) => !(el.dataset.rendered && el.dataset.theme === theme),
  );
  for (const el of nodes) {
    const source = el.dataset.source ?? "";
    try {
      const svg = await renderDiagram(source, theme);
      if (!el.isConnected && el !== root && !root.contains(el)) continue;
      if (el.dataset.source !== source) continue; // changed while rendering
      el.innerHTML = svg;
      el.dataset.rendered = "true";
      el.dataset.theme = theme;
    } catch (error) {
      showError(el, error);
      el.dataset.theme = theme;
    }
  }
}
