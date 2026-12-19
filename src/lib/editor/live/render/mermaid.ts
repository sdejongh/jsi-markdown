/**
 * Lazy Mermaid rendering, cached by (theme, source). Rendering is done with
 * `securityLevel: "strict"` and the produced SVG is additionally sanitised
 * with DOMPurify before it touches the editor DOM (documents are untrusted).
 */
export interface DiagramResult {
  svg: string | null;
  error: string | null;
  width: number;
  height: number;
}

type MermaidApi = typeof import("mermaid").default;
type Purifier = typeof import("dompurify").default;

let api: Promise<{ mermaid: MermaidApi; purify: Purifier }> | null = null;

function loadMermaid() {
  if (!api) {
    api = Promise.all([import("mermaid"), import("dompurify")]).then(([m, p]) => {
      const mermaid = m.default;
      mermaid.initialize({ startOnLoad: false, securityLevel: "strict" });
      return { mermaid, purify: p.default };
    });
    api.catch(() => {
      api = null;
    });
  }
  return api;
}

const CACHE_LIMIT = 60;
const done = new Map<string, DiagramResult>();
const pending = new Map<string, Promise<DiagramResult>>();
let counter = 0;

function key(source: string, dark: boolean): string {
  return (dark ? "D:" : "L:") + source;
}

/** The finished result for this source, if already rendered. */
export function peekDiagram(source: string, dark: boolean): DiagramResult | undefined {
  return done.get(key(source, dark));
}

/** Last known height of a diagram (any theme), used for height estimates. */
export function diagramHeight(source: string): number {
  const r = done.get(key(source, false)) ?? done.get(key(source, true));
  return r && r.svg ? r.height : -1;
}

export function renderDiagram(source: string, dark: boolean): Promise<DiagramResult> {
  const k = key(source, dark);
  const hit = done.get(k);
  if (hit) return Promise.resolve(hit);
  const running = pending.get(k);
  if (running) return running;
  const p = loadMermaid()
    .then(async ({ mermaid, purify }) => {
      const id = `cm-lp-mermaid-${++counter}`;
      const out = await mermaid.render(id, source, {
        config: { theme: dark ? "dark" : "default", securityLevel: "strict" },
      });
      const svg = purify.sanitize(out.svg, {
        USE_PROFILES: { svg: true, svgFilters: true, html: true },
        ADD_TAGS: ["foreignObject"],
        HTML_INTEGRATION_POINTS: { foreignobject: true },
      });
      return { svg, error: null, width: out.width, height: out.height } satisfies DiagramResult;
    })
    .catch((e: unknown) => {
      const message = e instanceof Error ? e.message : String(e);
      return { svg: null, error: message, width: 0, height: 0 } satisfies DiagramResult;
    })
    .then((r) => {
      pending.delete(k);
      if (done.size >= CACHE_LIMIT) done.delete(done.keys().next().value as string);
      done.set(k, r);
      return r;
    });
  pending.set(k, p);
  return p;
}

/** Put a diagram result into a container element. */
export function fillDiagram(el: HTMLElement, r: DiagramResult): void {
  el.classList.remove("cm-lp-diagram-pending");
  if (r.svg !== null) {
    el.classList.remove("cm-lp-diagram-error");
    // Sanitised SVG produced by Mermaid in strict mode.
    el.innerHTML = r.svg;
  } else {
    el.classList.add("cm-lp-diagram-error");
    el.textContent = r.error ?? "";
  }
}
