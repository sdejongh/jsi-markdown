import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { enhance, renderMarkdown } from "./index";
import { clearMermaidCache, hashSource, mermaidBackend, mermaidCacheSize } from "./mermaid";

const svgFor = (source: string, theme: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><text>${theme}:${source.length}</text><script>alert(1)</script></svg>`;

async function mount(source: string): Promise<HTMLElement> {
  const root = document.createElement("div");
  root.innerHTML = (await renderMarkdown(source)).html;
  document.body.appendChild(root);
  return root;
}

describe("mermaid enhance", () => {
  let render: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    clearMermaidCache();
    render = vi.fn(async (_id: string, source: string, theme: string) => svgFor(source, theme));
    vi.spyOn(mermaidBackend, "render").mockImplementation(render as never);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("does nothing (and never loads mermaid) without placeholders", async () => {
    const root = await mount("# no diagram");
    await enhance(root);
    expect(render).not.toHaveBeenCalled();
  });

  it("renders placeholders to sanitised SVG", async () => {
    const root = await mount("```mermaid\ngraph TD; A-->B\n```\n");
    await enhance(root, { theme: "light" });
    const el = root.querySelector<HTMLElement>(".mermaid-diagram")!;
    expect(el.dataset.rendered).toBe("true");
    expect(el.querySelector("svg text")?.textContent).toMatch(/^light:/);
    expect(el.querySelector("script")).toBeNull();
    expect(el.dataset.source).toBe("graph TD; A-->B\n");
  });

  it("skips already rendered nodes and caches by source + theme", async () => {
    const root = await mount("```mermaid\ngraph TD; A-->B\n```\n");
    await enhance(root, { theme: "light" });
    await enhance(root, { theme: "light" });
    expect(render).toHaveBeenCalledTimes(1);

    // A fresh placeholder with the same source reuses the cached SVG.
    const second = await mount("```mermaid\ngraph TD; A-->B\n```\n");
    await enhance(second, { theme: "light" });
    expect(render).toHaveBeenCalledTimes(1);
    expect(mermaidCacheSize()).toBe(1);

    // A theme change re-renders once, then is cached too.
    await enhance(root, { theme: "dark" });
    expect(render).toHaveBeenCalledTimes(2);
    expect(root.querySelector("svg text")?.textContent).toMatch(/^dark:/);
    await enhance(root, { theme: "light" });
    expect(render).toHaveBeenCalledTimes(2);
  });

  it("renders several diagrams and different sources separately", async () => {
    const root = await mount("```mermaid\nA\n```\n\n```mermaid\nBB\n```\n");
    await enhance(root);
    expect(render).toHaveBeenCalledTimes(2);
    expect([...root.querySelectorAll("svg text")].map((n) => n.textContent)).toEqual(["light:1", "light:2"]);
  });

  it("shows a readable error block for invalid diagrams and keeps going", async () => {
    render.mockImplementation(async (_id: string, source: string, theme: string) => {
      if (source.startsWith("bad")) throw new Error("Parse error on line 1");
      return svgFor(source, theme);
    });
    const root = await mount("```mermaid\nbad diagram\n```\n\n```mermaid\ngood\n```\n");
    await enhance(root);
    const [bad, good] = root.querySelectorAll<HTMLElement>(".mermaid-diagram");
    expect(bad.querySelector(".mermaid-error pre")?.textContent).toBe("Parse error on line 1");
    expect(bad.dataset.rendered).toBe("error");
    expect(good.querySelector("svg")).not.toBeNull();
  });

  it("hashes sources deterministically", () => {
    expect(hashSource("a")).toBe(hashSource("a"));
    expect(hashSource("a")).not.toBe(hashSource("b"));
  });
});
