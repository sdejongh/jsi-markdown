/**
 * Lazy KaTeX rendering with a bounded cache. KaTeX (JS, CSS and fonts) is
 * bundled by Vite and only loaded the first time math is displayed.
 */
type Katex = typeof import("katex").default;

let katex: Katex | null = null;
let loading: Promise<Katex> | null = null;

export function katexLoaded(): boolean {
  return katex !== null;
}

export function loadKatex(): Promise<Katex> {
  if (katex) return Promise.resolve(katex);
  if (!loading) {
    loading = Promise.all([import("katex"), import("katex/dist/katex.min.css").catch(() => undefined)]).then(([mod]) => {
      katex = (mod as unknown as { default?: Katex }).default ?? (mod as unknown as Katex);
      return katex;
    });
    loading.catch(() => {
      loading = null;
    });
  }
  return loading;
}

export interface MathResult {
  html: string | null;
  error: string | null;
}

const CACHE_LIMIT = 500;
/** Longer sources are shown as plain text and never cached. */
const MAX_TEX_LENGTH = 8000;
const cache = new Map<string, MathResult>();

/** Render TeX to HTML (KaTeX must be loaded). Never throws. */
export function renderTex(tex: string, display: boolean): MathResult {
  if (tex.length > MAX_TEX_LENGTH) return { html: null, error: null };
  const key = (display ? "D" : "I") + tex;
  const hit = cache.get(key);
  if (hit) return hit;
  let result: MathResult;
  if (!katex) return { html: null, error: null };
  try {
    const html = katex.renderToString(tex, {
      displayMode: display,
      throwOnError: false,
      trust: false,
      strict: "ignore",
      output: "htmlAndMathml",
      maxExpand: 1000,
      maxSize: 50,
    });
    result = { html, error: null };
  } catch (e) {
    result = { html: null, error: e instanceof Error ? e.message : String(e) };
  }
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value as string);
  cache.set(key, result);
  return result;
}

/**
 * Fill `el` with the rendered TeX. Synchronous when KaTeX is already loaded;
 * otherwise shows the source as a placeholder and calls `onAsync` once filled
 * (so the caller can request a re-measure).
 */
export function fillMath(el: HTMLElement, tex: string, display: boolean, onAsync?: () => void): void {
  const apply = () => {
    const r = renderTex(tex, display);
    el.classList.remove("cm-lp-math-pending");
    if (r.html !== null) {
      // KaTeX output is generated markup (trust: false), not document HTML.
      el.innerHTML = r.html;
      el.classList.remove("cm-lp-math-error");
    } else {
      el.textContent = r.error ?? tex;
      el.classList.add("cm-lp-math-error");
      if (r.error) el.title = r.error;
    }
  };
  if (katexLoaded()) {
    apply();
    return;
  }
  el.textContent = tex;
  el.classList.add("cm-lp-math-pending");
  loadKatex().then(
    () => {
      apply();
      onAsync?.();
    },
    (e: unknown) => {
      el.classList.remove("cm-lp-math-pending");
      el.classList.add("cm-lp-math-error");
      el.title = e instanceof Error ? e.message : String(e);
    },
  );
}
