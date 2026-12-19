import { describe, expect, it } from "vitest";
import en from "../i18n/locales/en/themes";
import fr from "../i18n/locales/fr/themes";
import { contrast, parseCss, resolveVariables, stripComments } from "./css-parse";
import { DEFAULT_THEME_ID, loadThemeCss, renderThemes, themeBackground } from "./index";

const ids = renderThemes.map((theme) => theme.id);

describe("registry", () => {
  it("has unique ids and github first", () => {
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids[0]).toBe("github");
    expect(DEFAULT_THEME_ID).toBe("github");
  });

  it("has a description in both languages", () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(fr).sort());
    for (const theme of renderThemes) {
      const [ns, key] = theme.description.split(".");
      expect(ns).toBe("themes");
      expect(en[key as keyof typeof en]).toBeTruthy();
      expect(fr[key as keyof typeof fr]).toBeTruthy();
    }
  });
});

describe("loadThemeCss", () => {
  it("falls back to the default theme for unknown ids", async () => {
    expect(await loadThemeCss("does-not-exist")).toBe(await loadThemeCss("github"));
    expect(await loadThemeCss("__proto__")).toBe(await loadThemeCss("github"));
  });

  it("returns distinct stylesheets that include the shared base", async () => {
    const all = await Promise.all(ids.map((id) => loadThemeCss(id)));
    expect(new Set(all).size).toBe(ids.length);
    for (const css of all) expect(css).toContain("--md-hl-keyword");
  });
});

describe.each(ids)("theme %s", (id) => {
  const theme = renderThemes.find((t) => t.id === id)!;

  it("scopes every selector under .markdown-body and loads nothing remote", async () => {
    const css = await loadThemeCss(id);
    expect(css).not.toMatch(/@import|@font-face/);
    expect(stripComments(css)).not.toMatch(/url\(/i);
    expect(css).not.toMatch(/https?:\/\//);
    for (const rule of parseCss(css)) {
      for (const selector of rule.selectors) {
        expect(selector.startsWith("@") || /^\.markdown-body(?![\w-])/.test(selector), selector).toBe(true);
      }
    }
  });

  it("covers the whole DOM vocabulary", async () => {
    const css = await loadThemeCss(id);
    for (const needle of [
      "task-list-item", "markdown-alert-note", "markdown-alert-tip", "markdown-alert-important",
      "markdown-alert-warning", "markdown-alert-caution", "markdown-alert-title", "footnote-ref",
      "section.footnotes", "table-of-contents", "math-block", "math-error", "mermaid-diagram", "hljs-keyword",
      "hljs-string", "hljs-number", "hljs-comment", "hljs-title", "hljs-built_in", "hljs-attr", "hljs-addition",
      "hljs-deletion", "@media print", "break-inside", "kbd", "mark", "abbr", "dl", "dt",
    ]) {
      expect(css, needle).toContain(needle);
    }
  });

  const schemes = theme.scheme === "auto" ? (["light", "dark"] as const) : ([theme.scheme] as const);
  it.each(schemes)("meets WCAG AA contrast in the %s scheme", async (scheme) => {
    const v = resolveVariables(await loadThemeCss(id), scheme);
    const bg = v["--md-bg"];
    const onBg = ["--md-fg", "--md-heading", "--md-muted", "--md-link", "--md-link-hover", "--md-link-visited",
      "--md-note", "--md-tip", "--md-important", "--md-warning", "--md-caution", "--md-error"];
    for (const name of onBg) expect.soft(contrast(v[name], bg), `${name} on bg`).toBeGreaterThanOrEqual(4.5);
    for (const name of ["--md-code-fg", "--md-hl-comment", "--md-hl-keyword", "--md-hl-string", "--md-hl-number",
      "--md-hl-title", "--md-hl-type", "--md-hl-attr", "--md-hl-variable", "--md-hl-meta", "--md-hl-tag",
      "--md-hl-regexp", "--md-hl-symbol"]) {
      expect.soft(contrast(v[name], v["--md-code-bg"]), `${name} on code bg`).toBeGreaterThanOrEqual(4.5);
    }
    expect.soft(contrast(v["--md-hl-add-fg"], v["--md-hl-add-bg"]), "addition").toBeGreaterThanOrEqual(4.5);
    expect.soft(contrast(v["--md-hl-del-fg"], v["--md-hl-del-bg"]), "deletion").toBeGreaterThanOrEqual(4.5);
    expect.soft(contrast(v["--md-fg"], v["--md-code-bg"]), "fg on code bg").toBeGreaterThanOrEqual(4.5);
    expect.soft(contrast(v["--md-inline-fg"], v["--md-inline-bg"]), "inline code").toBeGreaterThanOrEqual(4.5);
    expect.soft(contrast(v["--md-mark-fg"], v["--md-mark-bg"]), "mark").toBeGreaterThanOrEqual(4.5);
  });

  it("keeps themeBackground in sync with --md-bg", async () => {
    const css = await loadThemeCss(id);
    for (const scheme of ["light", "dark"] as const) {
      const colour = themeBackground(id, scheme);
      expect(colour).toMatch(/^#[0-9a-f]{6}$/i);
      const effective = theme.scheme === "auto" ? scheme : theme.scheme;
      expect(resolveVariables(css, effective)["--md-bg"]).toBe(colour);
    }
  });
});

describe("themeBackground", () => {
  it("falls back to the default theme", () => {
    expect(themeBackground("nope", "dark")).toBe(themeBackground("github", "dark"));
  });
});
