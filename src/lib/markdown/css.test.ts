import { describe, expect, it } from "vitest";
import { getBaseCss } from "./index";

describe("getBaseCss", () => {
  it("contains KaTeX layout rules, structural rules and bundled font faces", async () => {
    const css = await getBaseCss();
    expect(css).toContain(".katex");
    expect(css).toContain(".math-block");
    expect(css).toContain(".mermaid-diagram");
    expect(css).toContain("contains-task-list");
    expect(css).toMatch(/@font-face\{font-family:"KaTeX_Main"/);
    expect(css).not.toMatch(/https?:\/\//);
  });

  it("drops @font-face rules when fontBaseUrl is null", async () => {
    const css = await getBaseCss({ fontBaseUrl: null });
    expect(css).not.toContain("@font-face");
    expect(css).toContain(".katex");
  });

  it("rewrites font urls against a custom base", async () => {
    const css = await getBaseCss({ fontBaseUrl: "file:///fonts/" });
    expect(css).toContain('url("file:///fonts/KaTeX_Main-Regular.woff2")');
    expect(css.match(/@font-face/g)!.length).toBe(20);
  });
});
