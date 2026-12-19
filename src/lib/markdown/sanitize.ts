/**
 * HTML sanitisation. THIS IS A SECURITY BOUNDARY: opened documents are untrusted
 * and the webview has IPC access to the file system.
 *
 * Two DOMPurify instances (created lazily, never the shared default one):
 *  - `sanitizeHtml`: rendered Markdown, including raw HTML written in the document.
 *  - `sanitizeSvg`: the SVG produced by Mermaid.
 */
import DOMPurify from "dompurify";

type Purify = ReturnType<typeof DOMPurify>;
type ResolveUrl = ((url: string, kind: "image" | "link") => string) | null;

/** Same as DOMPurify's default plus the `asset:` scheme used by Tauri for local files. */
const ALLOWED_URI = /^(?:(?:https?|mailto|tel|asset):|[^a-z]|[a-z+.-]+(?:[^a-z+.:-]|$))/i;

const FORBID_TAGS = [
  "script", "style", "iframe", "frame", "frameset", "object", "embed", "applet", "form", "base", "meta", "link",
  "button", "select", "option", "optgroup", "textarea", "noscript", "template", "dialog", "portal", "slot", "map", "area",
];
const FORBID_ATTR = ["usemap", "srcset", "formaction", "action", "srcdoc", "ping", "http-equiv", "autofocus", "popover", "popovertarget"];

const STYLE_PROPERTIES = new Set([
  "color", "background-color", "text-align", "vertical-align", "width", "height", "min-width", "min-height",
  "max-width", "max-height", "top", "bottom", "left", "right", "margin", "margin-top", "margin-right",
  "margin-bottom", "margin-left", "padding", "padding-top", "padding-right", "padding-bottom", "padding-left",
  "border-width", "border-style", "border-color", "border-top-width", "border-bottom-width", "border-left-width",
  "border-right-width", "border-bottom-style", "border-right-style", "border-top-style", "border-left-style", "border-top-width", "border-top-color", "border-bottom-color", "border-left-color", "border-right-color", "vertical-align", "font-size", "font-weight", "font-style", "text-decoration",
  "line-height", "white-space", "float", "clear",
]);
const SAFE_STYLE_VALUE = /^[\w\s.#%(),+/*-]+$/;

/**
 * Keep only harmless declarations of an inline `style` attribute (KaTeX needs sizes and margins).
 * No `position`, no `url()`, no `expression()`: a document must not be able to overlay the app.
 */
export function filterStyle(value: string): string {
  const kept: string[] = [];
  for (const decl of value.split(";")) {
    const colon = decl.indexOf(":");
    if (colon < 0) continue;
    const prop = decl.slice(0, colon).trim().toLowerCase();
    const val = decl.slice(colon + 1).trim();
    if (!STYLE_PROPERTIES.has(prop)) continue;
    if (!SAFE_STYLE_VALUE.test(val) || /url\(|expression|var\(|env\(|image-set|\\/i.test(val)) continue;
    kept.push(`${prop}:${val}`);
  }
  return kept.join(";");
}

let markdownPurify: Purify | null = null;
let svgPurify: Purify | null = null;
/** The `resolveUrl` of the sanitisation currently running (the call is synchronous). */
let activeResolver: ResolveUrl = null;

const MEDIA_TAGS = new Set(["IMG", "SOURCE", "VIDEO", "AUDIO"]);
const INPUT_ATTRIBUTES = new Set(["type", "checked", "class", "disabled", "id", "title"]);

/**
 * `data-source` (Mermaid) and `data-tex` (math) hold verbatim source text, which legitimately contains
 * sequences such as `-->` or `]>` that DOMPurify's XML hardening rejects in attribute values. Their
 * value is masked while DOMPurify inspects it and restored afterwards. They are plain data: nothing
 * ever interprets them as HTML.
 */
const VERBATIM_ATTRIBUTES = new Set(["data-source", "data-tex"]);
const verbatim = new Map<Element, [string, string][]>();

function createMarkdownPurify(): Purify {
  const purify = DOMPurify(window);
  purify.addHook("uponSanitizeAttribute", (node, data) => {
    if (VERBATIM_ATTRIBUTES.has(data.attrName) && node instanceof Element) {
      const original = node.getAttribute(data.attrName) ?? "";
      if (/[<>]/.test(original)) {
        const list = verbatim.get(node) ?? [];
        list.push([data.attrName, original]);
        verbatim.set(node, list);
        data.attrValue = original.replace(/[<>]/g, "\uE000");
      }
      return;
    }
    if (data.attrName === "style") {
      const filtered = filterStyle(data.attrValue);
      if (filtered) data.attrValue = filtered;
      else data.keepAttr = false;
    }
  });
  purify.addHook("afterSanitizeAttributes", (node) => {
    const saved = node instanceof Element ? verbatim.get(node) : undefined;
    if (saved) {
      for (const [attr, value] of saved) (node as Element).setAttribute(attr, value);
      verbatim.delete(node as Element);
    }
    const name = node.nodeName;
    if (name === "INPUT") {
      // Only task list checkboxes are allowed: neutralise anything else.
      for (const attr of Array.from(node.attributes)) {
        if (!INPUT_ATTRIBUTES.has(attr.name.toLowerCase()) && !attr.name.startsWith("data-")) node.removeAttribute(attr.name);
      }
      node.setAttribute("type", "checkbox");
      return;
    }
    if (!activeResolver) return;
    if (MEDIA_TAGS.has(name) && node.hasAttribute("src")) {
      node.setAttribute("src", activeResolver(node.getAttribute("src") ?? "", "image"));
    } else if (name === "A" && node.hasAttribute("href")) {
      node.setAttribute("href", activeResolver(node.getAttribute("href") ?? "", "link"));
    }
  });
  return purify;
}

/** Sanitise rendered Markdown. `resolveUrl` is applied to the surviving image/link URLs. */
export function sanitizeHtml(html: string, resolveUrl: ResolveUrl = null): string {
  markdownPurify ??= createMarkdownPurify();
  activeResolver = resolveUrl;
  try {
    return markdownPurify.sanitize(html, {
      USE_PROFILES: { html: true, svg: true, svgFilters: true, mathMl: true },
      FORBID_TAGS,
      FORBID_ATTR,
      ADD_TAGS: ["semantics", "annotation"],
      ADD_ATTR: ["encoding"],
      ALLOWED_URI_REGEXP: ALLOWED_URI,
      ALLOW_DATA_ATTR: true,
      ALLOW_ARIA_ATTR: true,
      ALLOW_UNKNOWN_PROTOCOLS: false,
      SANITIZE_NAMED_PROPS: false,
      RETURN_TRUSTED_TYPE: false,
    });
  } finally {
    activeResolver = null;
    verbatim.clear();
  }
}

/** Sanitise a Mermaid SVG. Mermaid's own `<style>` element is kept (its rules are scoped to the diagram id). */
export function sanitizeSvg(svg: string): string {
  svgPurify ??= DOMPurify(window);
  return svgPurify.sanitize(svg, {
    USE_PROFILES: { svg: true, svgFilters: true, html: true },
    ADD_TAGS: ["foreignObject"],
    HTML_INTEGRATION_POINTS: { foreignobject: true },
    FORBID_TAGS: FORBID_TAGS.filter((tag) => tag !== "style"),
    FORBID_ATTR,
    ALLOWED_URI_REGEXP: ALLOWED_URI,
    RETURN_TRUSTED_TYPE: false,
  });
}
