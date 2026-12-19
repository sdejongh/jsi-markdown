/**
 * Renders a small sample of a render theme in an isolated shadow root (theme
 * CSS is scoped to `.markdown-body`, so several themes cannot share a document).
 */
import type { ActionReturn } from "svelte/action";
import { loadThemeCss, themeBackground } from "../../themes";

const SAMPLE = `
<h3>Heading</h3>
<p>Body text with <strong>bold</strong>, <em>italic</em>, a <a href="#">link</a> and <code>code</code>.</p>
<blockquote><p>A quotation.</p></blockquote>
<pre><code class="hljs language-js"><span class="hljs-keyword">const</span> x = <span class="hljs-number">42</span>;</code></pre>
`;

export interface ThemeSampleParams {
  id: string;
  scheme: "light" | "dark";
  /** Extra CSS appended after the theme (user custom CSS). */
  extraCss?: string;
}

export function themeSample(node: HTMLElement, params: ThemeSampleParams): ActionReturn<ThemeSampleParams> {
  const root = node.shadowRoot ?? node.attachShadow({ mode: "open" });
  let token = 0;

  async function render(next: ThemeSampleParams) {
    const current = ++token;
    let css = "";
    try {
      css = await loadThemeCss(next.id);
    } catch (error) {
      console.warn(`[settings] cannot load theme ${next.id}`, error);
    }
    if (current !== token) return;
    const background = themeBackground(next.id, next.scheme);
    root.innerHTML = "";
    const style = document.createElement("style");
    style.textContent = `:host{display:block;overflow:hidden;background:${background}}
.markdown-body{box-sizing:border-box;padding:12px 14px;font-size:12px;pointer-events:none;user-select:none;transform-origin:top left}
.markdown-body>*:first-child{margin-top:0!important}
${css}
${next.extraCss ?? ""}`;
    const body = document.createElement("div");
    body.className = "markdown-body";
    body.dataset.scheme = next.scheme;
    body.innerHTML = SAMPLE;
    root.append(style, body);
  }

  void render(params);
  return {
    update: (next) => void render(next),
    destroy: () => {
      token++;
    },
  };
}
